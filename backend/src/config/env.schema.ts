import { z } from 'zod';

/**
 * The single declaration of every environment variable this process reads.
 *
 * This schema is a security boundary, not only a type check. Configuration is
 * the easiest place to silently undo an authentication decision, because
 * lowering a number in a `.env` file looks like a settings change rather than a
 * code change. The floors below are therefore enforced at startup and the
 * process refuses to boot beneath them (CLAUDE.md hard rule 8).
 *
 * `.env.example` mirrors this file exactly. When one changes, both change.
 */

/**
 * Environment variables are always strings, so `z.coerce.boolean()` is wrong
 * here: it applies JavaScript truthiness and turns the string "false" into
 * `true`. Parse the accepted spellings explicitly instead.
 */
const envBoolean = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.enum(['true', 'false', '1', '0']))
  .transform((value) => value === 'true' || value === '1');

/** Comma-separated list → trimmed, non-empty entries. */
const envList = z.string().transform((value) =>
  value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0),
);

const postgresUrl = z
  .string()
  .refine(
    (value) =>
      value.startsWith('postgresql://') || value.startsWith('postgres://'),
    'must be a postgresql:// connection string',
  );

/**
 * Mastra Model Router identifier: `provider/model`, e.g.
 * `google/gemini-3.6-flash` or `openrouter/deepseek/deepseek-chat` (gateway
 * ids carry a second slash). Model identity is configuration, never code
 * (docs/plans/02-agent-core.md §4.5), so this is the only shape check the
 * process can make — whether the model exists is the provider's answer.
 */
const modelString = z
  .string()
  .regex(
    /^[^\s/]+\/\S+$/,
    'must be a provider/model string, e.g. google/gemini-3.6-flash',
  );

// OWASP Password Storage Cheat Sheet baseline. These are floors, not defaults:
// a lower value may be faster, but it is a weaker password hash.
const ARGON2_MIN_MEMORY_COST = 19456; // 19 MiB
const ARGON2_MIN_TIME_COST = 2;
const ARGON2_MIN_PARALLELISM = 1;

// A 32-character minimum, so a secret cannot be a memorable word someone typed
// in a hurry. Generate with:
//   node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
const JWT_SECRET_MIN_LENGTH = 32;

export const EnvSchema = z
  .object({
    // ─── application ────────────────────────────────────────────────
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    API_URL: z.url(),
    FRONTEND_URL: z.url(),
    CORS_ORIGINS: envList,

    /**
     * How many reverse proxies stand in front of this process. `0` disables
     * Express's `trust proxy` entirely.
     *
     * A number rather than a boolean, because the correct value is a property of
     * the deployment topology and gets it wrong in both directions. Set too low,
     * `req.ip` is the proxy's address: the global throttler then buckets every
     * caller together (`docs/04-api-contract.md` §3) and the audit columns on
     * `refresh_tokens` record the load balancer. Set too high — or set at all
     * with no proxy in front — a client dictates its own `X-Forwarded-For`,
     * poisoning that audit trail and resetting its own rate-limit bucket at
     * will. So the default is `0`, which is right for local development and for
     * the e2e suite, and a deployment states its own hop count.
     *
     * Azure Container Apps alone is `1` (measured). A proxying CDN in front of it
     * (Cloudflare with the orange cloud on) makes it `2`. See
     * `docs/08-deployment.md` §4.
     */
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

    /**
     * The release this process was built as — `v1.4.0` — reported by
     * `GET /health/live`. `dev` anywhere that is not a release build.
     *
     * Set by the image, never by hand. The release workflow passes it to
     * `docker build` as a build argument and the Dockerfile bakes it in as
     * `ENV`, so a rolled-back image reports its own version rather than the
     * newest one. An application setting of the same name on the host would
     * override the baked value and make every image claim one version — and
     * the deploy workflow, which waits for `/health/live` to report the version
     * it just deployed, would then wait for ever. See `docs/08-deployment.md` §13.
     *
     * Deliberately not pattern-checked. A malformed value is caught by that same
     * wait, and refusing to boot over the spelling of a label would turn a
     * cosmetic mistake into an outage.
     */
    APP_VERSION: z.string().min(1).default('dev'),

    // ─── database ───────────────────────────────────────────────────
    DATABASE_URL: postgresUrl,
    // Required only under NODE_ENV=test; see the cross-field checks below.
    DATABASE_URL_TEST: postgresUrl.optional(),

    // ─── authentication ─────────────────────────────────────────────
    JWT_ACCESS_SECRET: z
      .string()
      .min(
        JWT_SECRET_MIN_LENGTH,
        `must be at least ${JWT_SECRET_MIN_LENGTH} characters`,
      ),
    JWT_REFRESH_SECRET: z
      .string()
      .min(
        JWT_SECRET_MIN_LENGTH,
        `must be at least ${JWT_SECRET_MIN_LENGTH} characters`,
      ),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL: z.string().default('7d'),

    ARGON2_MEMORY_COST: z.coerce
      .number()
      .int()
      .min(
        ARGON2_MIN_MEMORY_COST,
        `must be at least ${ARGON2_MIN_MEMORY_COST} (OWASP baseline)`,
      )
      .default(ARGON2_MIN_MEMORY_COST),
    ARGON2_TIME_COST: z.coerce
      .number()
      .int()
      .min(
        ARGON2_MIN_TIME_COST,
        `must be at least ${ARGON2_MIN_TIME_COST} (OWASP baseline)`,
      )
      .default(ARGON2_MIN_TIME_COST),
    ARGON2_PARALLELISM: z.coerce
      .number()
      .int()
      .min(ARGON2_MIN_PARALLELISM)
      .default(ARGON2_MIN_PARALLELISM),

    // ─── single-use tokens ──────────────────────────────────────────
    EMAIL_VERIFICATION_TTL_HOURS: z.coerce
      .number()
      .int()
      .positive()
      .default(24),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(30),

    // ─── email ──────────────────────────────────────────────────────
    MAIL_HOST: z.string().min(1),
    MAIL_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    MAIL_SECURE: envBoolean.default(false),
    MAIL_USER: z.string().optional(),
    MAIL_PASSWORD: z.string().optional(),
    MAIL_FROM_NAME: z.string().min(1).default('Itinera'),
    MAIL_FROM_ADDRESS: z.email(),

    // ─── agent ──────────────────────────────────────────────────────
    AGENT_MODEL: modelString,
    AGENT_MODEL_LITE: modelString,
    AGENT_MODEL_FALLBACK: modelString.optional(),
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1),
    OPENROUTER_API_KEY: z.string().min(1).optional(),

    // ─── mcp ────────────────────────────────────────────────────────
    /**
     * Optional, and that is a decision rather than laxity. Without it the
     * Mapbox MCP server is simply not registered: the process boots, the agent
     * runs, and it truthfully stops claiming to know anything about maps
     * (`withToolGuidance` generates the capability list from the tools that
     * actually resolved). Requiring it would make a clone of this repository
     * unrunnable for the sake of a degraded mode that already has to work,
     * because every spec in the suite runs in exactly that mode.
     */
    MAPBOX_ACCESS_TOKEN: z.string().min(1).optional(),

    // ─── travel supply ──────────────────────────────────────────────
    /**
     * Which catalogue of stays and activities the agent may search.
     *
     * `off` is a real state, not a debug flag: the supply tools are then never
     * built, so they are absent from the agent's tool set and from its prompt
     * rather than present and stubbed. That distinction is the whole point —
     * a stubbed tool makes the agent claim a capability it does not have
     * (CLAUDE.md §4.6.13), and its JSON Schema is still paid for on every turn.
     *
     * The default is `simulated` because that is the intended deployment. It is
     * inert until plan 05 stage 1 builds a source to bind: stage 0 constructs
     * none, so both settings resolve to no supply tools.
     */
    SUPPLY_PROVIDER: z.enum(['off', 'simulated']).default('simulated'),
    /**
     * Seeds the deterministic catalogue, so the same query returns the same
     * result on any machine and a thesis figure can cite the seed it was
     * produced with. Unused until stage 1.
     */
    SEED: z.coerce.number().int().default(42),
  })
  .superRefine((env, ctx) => {
    // Two token types exist so that compromising one does not yield the other.
    // Reusing a single secret quietly collapses that distinction.
    if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'must differ from JWT_ACCESS_SECRET',
      });
    }

    // An openrouter/ model resolves through the OpenRouter gateway, which
    // needs its key. Catching the pairing here turns a mid-conversation
    // fallback failure into a startup error.
    const models = [
      env.AGENT_MODEL,
      env.AGENT_MODEL_LITE,
      env.AGENT_MODEL_FALLBACK,
    ];
    if (
      models.some((model) => model?.startsWith('openrouter/')) &&
      !env.OPENROUTER_API_KEY
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['OPENROUTER_API_KEY'],
        message:
          'is required when any AGENT_MODEL* uses the openrouter/ gateway',
      });
    }

    // The e2e suite truncates tables. Without its own database it would do that
    // to whatever DATABASE_URL points at.
    if (env.NODE_ENV === 'test' && !env.DATABASE_URL_TEST) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL_TEST'],
        message: 'is required when NODE_ENV=test',
      });
    }

    if (env.NODE_ENV === 'production') {
      if (env.CORS_ORIGINS.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'must list at least one origin in production',
        });
      }
      // Credentialed CORS plus a wildcard origin would expose the refresh
      // cookie to any site that asks.
      if (env.CORS_ORIGINS.includes('*')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'must not be "*" in production; requests carry credentials',
        });
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/**
 * Parses and validates the raw environment.
 *
 * Throws with every offending variable named, because the failure mode this
 * prevents is a process that starts happily and fails hours later on first use.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = EnvSchema.safeParse(raw);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const variable = issue.path.join('.') || '(root)';
        return `  - ${variable}: ${issue.message}`;
      })
      .join('\n');

    throw new Error(
      `Invalid environment configuration:\n${details}\n\n` +
        'See backend/.env.example for the expected variables.',
    );
  }

  return result.data;
}
