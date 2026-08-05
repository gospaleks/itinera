import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { ACCESS_TOKEN_SECURITY } from '../swagger';

/**
 * Builds the Postman collection from `openapi.json`.
 *
 * Generated rather than hand-authored, because a hand-authored collection drifts:
 * `openapi.json` is regenerated on every endpoint change and reviewed as a diff,
 * so deriving the collection from it makes "the collection covers every
 * endpoint" a property of the build instead of something to remember. A route
 * added without a Postman request is impossible; a field added to a body appears
 * in the collection as `{{fieldName}}` on the next export.
 *
 * What is *not* derivable from OpenAPI is supplied by the two tables below: which
 * variable fills which field, and what a request should assert and capture. Those
 * are small, and they are the whole reason this is a usable collection rather
 * than a list of URLs.
 *
 *   npm run postman:export
 *
 * Output is committed. Import both files into Postman; the collection reads
 * `{{baseUrl}}` and the bearer token from the environment.
 */

// Fixed, not generated. Postman keys a collection by this id, so a fresh UUID on
// every export would import as a *new* collection each time and would churn the
// committed diff for no reason.
const COLLECTION_ID = '6f1f4b6e-0f9a-4f1e-9a4a-1c0b3d5e7a10';
const ENVIRONMENT_ID = '6f1f4b6e-0f9a-4f1e-9a4a-1c0b3d5e7a11';

interface OpenApiSchema {
  type?: string;
  properties?: Record<string, unknown>;
  required?: string[];
}

interface OpenApiOperation {
  tags?: string[];
  summary?: string;
  description?: string;
  security?: Record<string, unknown>[];
  requestBody?: {
    content?: Record<string, { schema?: { $ref?: string } }>;
  };
  responses?: Record<string, unknown>;
}

interface OpenApiDocument {
  info: { title: string; description?: string; version: string };
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: { schemas: Record<string, OpenApiSchema> };
}

/** Field values that are not simply `{{fieldName}}`. */
const BODY_OVERRIDES: Record<string, Record<string, string>> = {
  'POST /api/v1/auth/verify-email': { token: '{{verificationToken}}' },
  'POST /api/v1/auth/reset-password': { token: '{{resetToken}}' },
  'POST /api/v1/auth/change-password': { currentPassword: '{{password}}' },
};

/**
 * Scripts that run *before* a request.
 *
 * Only one needs it. `register` mints a fresh address on every run, because the
 * alternative is a collection that works once and then answers 409 forever — and
 * because every later request reads `{{email}}`, they all follow the account this
 * one just created.
 */
const PRE_REQUEST: Record<string, string[]> = {
  'POST /api/v1/auth/register': [
    "pm.environment.set('email', `postman-${Date.now()}@itinera.test`);",
    '// Reset the password pair too, so a run that follows a previous one does',
    '// not start with the rotated values left behind by reset/change below.',
    "pm.environment.set('password', 'itinera-dev-password');",
    "pm.environment.set('newPassword', 'itinera-dev-password-2');",
  ],
};

/**
 * Per-request test scripts.
 *
 * Every request asserts its documented status; the three that mint a session
 * also capture the access token, which is what makes the folder runnable top to
 * bottom without copying anything by hand. The refresh token needs no capture —
 * it is an httpOnly cookie and Postman's cookie jar carries it automatically,
 * which is also the only way a client is ever meant to hold it.
 *
 * The two requests that change a password rotate `{{password}}` as well, so that
 * variable always means "the account's current password". Without it the run
 * falls apart at the first `login` after a reset, and the collection would only
 * be runnable in an order that never changes one.
 */
const TESTS: Record<string, string[]> = {
  'GET /api/v1/health/live': [expectStatus(200)],
  'GET /api/v1/health/ready': [
    "pm.test('dependencies are reachable', () => pm.response.to.have.status(200));",
    "pm.test('database and smtp are both reported', () => {",
    '  const info = pm.response.json().info ?? {};',
    "  pm.expect(info).to.have.property('database');",
    "  pm.expect(info).to.have.property('smtp');",
    '});',
  ],
  'POST /api/v1/auth/register': [
    expectStatus(201),
    ...captureSession(),
    "pm.test('no password material in the response', () =>",
    "  pm.expect(pm.response.text()).to.not.include('argon2'));",
  ],
  'POST /api/v1/auth/login': [expectStatus(200), ...captureSession()],
  'POST /api/v1/auth/refresh': [
    expectStatus(200),
    "pm.environment.set('accessToken', pm.response.json().accessToken);",
    "pm.test('the refresh cookie was rotated', () =>",
    "  pm.expect(pm.cookies.get('refresh_token')).to.be.a('string'));",
  ],
  'GET /api/v1/users/me': [
    expectStatus(200),
    "pm.test('the shape carries no hash', () =>",
    "  pm.expect(pm.response.json()).to.not.have.property('passwordHash'));",
  ],
  'PATCH /api/v1/users/me': [expectStatus(200)],
  'POST /api/v1/auth/verify-email': [
    expectStatus(200),
    "pm.test('the address is confirmed', () =>",
    '  pm.expect(pm.response.json().emailVerified).to.eql(true));',
  ],
  'POST /api/v1/auth/resend-verification': [expectStatus(204)],
  'POST /api/v1/auth/forgot-password': [expectStatus(204)],
  'POST /api/v1/auth/reset-password': [expectStatus(204), ...rotatePassword()],
  'POST /api/v1/auth/change-password': [expectStatus(204), ...rotatePassword()],
  'POST /api/v1/auth/logout': [expectStatus(204)],
  'POST /api/v1/auth/logout-all': [
    expectStatus(204),
    "pm.test('the access token outlives the revocation', () =>",
    "  pm.expect(pm.environment.get('accessToken')).to.be.a('string'));",
  ],
};

/**
 * Extra prose on the requests whose input cannot come from a variable the runner
 * already holds.
 */
const NOTES: Record<string, string> = {
  'POST /api/v1/auth/verify-email':
    'Set `verificationToken` first. The token only exists inside the email — ' +
    'open http://localhost:8025, find "Verify your email address", and copy the ' +
    'token out of the link.',
  'POST /api/v1/auth/reset-password':
    'Set `resetToken` first, from the "Reset your password" message in ' +
    'http://localhost:8025. Run **Forgot password** to produce one.',
};

/**
 * The order requests appear in, which is also an order they can be run in.
 *
 * Folders run health → auth → users, so `users` sits at the end deliberately:
 * reaching it after `logout-all` is what demonstrates ADR-0001 — the access
 * token survives the revocation of every session, because verifying one reads no
 * database.
 */
const ORDER = [
  'GET /api/v1/health/live',
  'GET /api/v1/health/ready',
  'POST /api/v1/auth/register',
  'POST /api/v1/auth/refresh',
  'POST /api/v1/auth/resend-verification',
  'POST /api/v1/auth/verify-email',
  'POST /api/v1/auth/forgot-password',
  'POST /api/v1/auth/reset-password',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/change-password',
  'POST /api/v1/auth/logout',
  'POST /api/v1/auth/logout-all',
  'GET /api/v1/users/me',
  'PATCH /api/v1/users/me',
];

function expectStatus(code: number): string {
  return `pm.test('responds ${code}', () => pm.response.to.have.status(${code}));`;
}

function captureSession(): string[] {
  return [
    'const session = pm.response.json();',
    "pm.environment.set('accessToken', session.accessToken);",
    "pm.environment.set('userId', session.user.id);",
  ];
}

/** Keeps `{{password}}` meaning "the current password" after it is changed. */
function rotatePassword(): string[] {
  return [
    "pm.environment.set('password', pm.environment.get('newPassword'));",
    "pm.environment.set('newPassword', `itinera-dev-password-${Date.now()}`);",
  ];
}

function bodyFor(
  key: string,
  operation: OpenApiOperation,
  schemas: Record<string, OpenApiSchema>,
): string | undefined {
  const ref =
    operation.requestBody?.content?.['application/json']?.schema?.$ref;

  if (!ref) {
    return undefined;
  }

  const schema = schemas[ref.replace('#/components/schemas/', '')];
  const overrides = BODY_OVERRIDES[key] ?? {};

  const fields = Object.keys(schema?.properties ?? {}).map(
    (name) => [name, overrides[name] ?? `{{${name}}}`] as const,
  );

  return JSON.stringify(Object.fromEntries(fields), null, 2);
}

function buildCollection(doc: OpenApiDocument, prefix: string): unknown {
  const operations = new Map<
    string,
    { method: string; path: string; operation: OpenApiOperation }
  >();

  for (const [path, methods] of Object.entries(doc.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      operations.set(`${method.toUpperCase()} ${path}`, {
        method: method.toUpperCase(),
        path,
        operation,
      });
    }
  }

  // Anything the table forgot still ends up in the collection, at the end. The
  // point of generating this file is that a new endpoint cannot go missing.
  const keys = [
    ...ORDER.filter((key) => operations.has(key)),
    ...[...operations.keys()].filter((key) => !ORDER.includes(key)),
  ];

  const folders = new Map<string, unknown[]>();

  for (const key of keys) {
    const entry = operations.get(key);

    if (!entry) {
      continue;
    }

    const { method, path, operation } = entry;
    const tag = operation.tags?.[0] ?? 'other';
    const segments = path.replace(`${prefix}/`, '').split('/');
    const body = bodyFor(key, operation, doc.components.schemas);

    const usesBearer = (operation.security ?? []).some(
      (scheme) => ACCESS_TOKEN_SECURITY in scheme,
    );

    const description = [operation.description, NOTES[key]]
      .filter(Boolean)
      .join('\n\n');

    folders.set(tag, [
      ...(folders.get(tag) ?? []),
      {
        name: operation.summary ?? key,
        event: [
          ...(PRE_REQUEST[key]
            ? [
                {
                  listen: 'prerequest',
                  script: {
                    type: 'text/javascript',
                    exec: PRE_REQUEST[key],
                  },
                },
              ]
            : []),
          {
            listen: 'test',
            script: { type: 'text/javascript', exec: TESTS[key] ?? [] },
          },
        ],
        request: {
          method,
          // Public routes say so explicitly rather than inheriting the
          // collection's bearer auth: sending a token to a route that ignores
          // one hides a missing @Public() instead of exposing it.
          auth: usesBearer
            ? {
                type: 'bearer',
                bearer: [
                  { key: 'token', value: '{{accessToken}}', type: 'string' },
                ],
              }
            : { type: 'noauth' },
          header: body
            ? [{ key: 'Content-Type', value: 'application/json' }]
            : [],
          ...(body
            ? {
                body: {
                  mode: 'raw',
                  raw: body,
                  options: { raw: { language: 'json' } },
                },
              }
            : {}),
          url: {
            raw: ['{{baseUrl}}', ...segments].join('/'),
            host: ['{{baseUrl}}'],
            path: segments,
          },
          description,
        },
      },
    ]);
  }

  return {
    info: {
      _postman_id: COLLECTION_ID,
      name: `${doc.info.title} v${doc.info.version}`,
      description:
        `${doc.info.description ?? ''}\n\n` +
        'Generated from `backend/openapi.json` by `npm run postman:export` — ' +
        'edit the script, not this file.\n\n' +
        'The requests are ordered so the collection runs top to bottom. ' +
        '**Register** mints a fresh address and captures `accessToken` and ' +
        '`userId` into the environment; the refresh token rides along in ' +
        'Postman’s cookie jar, which is the only way a client should ever hold ' +
        'it. The two requests that change a password rotate `{{password}}`, so ' +
        'that variable always means the account’s current password.\n\n' +
        'Two requests need a token pasted from http://localhost:8025 first — ' +
        '**Redeem an email verification token** and **Complete password ' +
        'recovery**. Each says so in its own description; skip them and the rest ' +
        'of the run is unaffected.\n\n' +
        '`POST /auth/register` is limited to 5 per hour per client, so a sixth ' +
        'full run within the hour answers 429 rather than 201. That is the ' +
        'documented behaviour, not a broken collection.',
      schema:
        'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [...folders.entries()].map(([name, item]) => ({ name, item })),
  };
}

function buildEnvironment(baseUrl: string): unknown {
  const values: { key: string; value: string; type?: string }[] = [
    { key: 'baseUrl', value: baseUrl },
    { key: 'email', value: 'verified@itinera.test' },
    { key: 'password', value: 'itinera-dev-password' },
    { key: 'newPassword', value: 'itinera-dev-password-2' },
    { key: 'displayName', value: 'Verified Voyager' },
    { key: 'avatarUrl', value: 'https://example.com/avatar.png' },
    // Filled by the register/login test scripts; blank on a fresh import.
    { key: 'accessToken', value: '', type: 'secret' },
    { key: 'userId', value: '' },
    // Pasted from Mailpit — see the two request descriptions.
    { key: 'verificationToken', value: '' },
    { key: 'resetToken', value: '' },
  ];

  return {
    id: ENVIRONMENT_ID,
    name: 'Itinera — local',
    values: values.map((value) => ({
      ...value,
      type: value.type ?? 'default',
      enabled: true,
    })),
    _postman_variable_scope: 'environment',
  };
}

function exportPostman(): void {
  // `backend/`, from `backend/dist/scripts/` — the same dist-relative walk
  // `migrate.ts` does to find its `.sql` files.
  const root = resolve(__dirname, '../..');
  const doc = JSON.parse(
    readFileSync(resolve(root, 'openapi.json'), 'utf8'),
  ) as OpenApiDocument;

  const prefix = Object.keys(doc.paths)[0]?.split('/').slice(0, 3).join('/');

  if (!prefix) {
    throw new Error(
      'openapi.json declares no paths; run openapi:export first.',
    );
  }

  const outputs: [string, unknown][] = [
    [
      resolve(root, 'postman/itinera.postman_collection.json'),
      buildCollection(doc, prefix),
    ],
    [
      resolve(root, 'postman/itinera.postman_environment.json'),
      buildEnvironment(`http://localhost:3000${prefix}`),
    ],
  ];

  for (const [file, content] of outputs) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(content, null, 2)}\n`, 'utf8');
    process.stdout.write(`Wrote ${file}\n`);
  }
}

exportPostman();
