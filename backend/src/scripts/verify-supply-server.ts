import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { MCP_INSPECTOR_PACKAGE } from '../mcp/mcp.constants';
import {
  BOOKING_RESOURCE_TEMPLATE,
  CHECK_AVAILABILITY_TOOL_ID,
  CHOOSE_STAY_PROMPT,
  CREATE_BOOKING_TOOL_ID,
  DESTINATIONS_RESOURCE_URI,
  HOLD_OPTION_TOOL_ID,
  SEARCH_ACTIVITIES_TOOL_ID,
  SEARCH_STAYS_TOOL_ID,
  TRAVEL_SUPPLY_PROMPTS,
  TRAVEL_SUPPLY_RESOURCE_URIS,
  TRAVEL_SUPPLY_TOOL_IDS,
} from '../mcp/travel-supply';

/**
 * Proves the `travel-supply` MCP server standards-compliant, using a client this
 * project did not write.
 *
 * The twin of `verify-mcp-server.ts`, and the second half of plan 05's claim
 * that ADR-0003 settled a *reusable* pattern: the same script shape, against the
 * same pinned Inspector, over a completely different domain. `npm test` already
 * drives this server through a real SDK `Client` in-process
 * (`travel-supply.server.spec.ts`); what only a spawned subprocess can show is
 * that a third-party client, over a real stdio transport, sees what the codebase
 * says it should.
 *
 * **Two claims here exist nowhere else, and both are about what the protocol
 * cannot do.**
 *
 * 1. **`search_stays` returns rather than suspending.** In the agent it pauses
 *    the run and waits for the traveller to choose. Over `tools/call` there is
 *    one request and one response, so the server binding is given
 *    `selection: 'return'` — and a regression to `'suspend'` would not error, it
 *    would *hang*. This script's `tools/call` completing is the assertion.
 * 2. **`create_booking` goes through ungated**, with `requireApproval: true`
 *    declared on it. `@mastra/mcp`'s handler validates arguments and calls
 *    `execute` (`dist/index.js:35169`, `:35256`) and never reads the field. That
 *    is the pair of evidence §4.6.39 keeps, now on a second server and a third
 *    gated tool.
 *
 * **What it cannot show.** Each `inspect()` spawns the Inspector, which spawns a
 * fresh server subprocess, so a booking written by one command is gone by the
 * next — the demo store lives in that process's memory. Dynamic resource
 * enumeration within one session is proved by the in-memory spec instead. And
 * the elicitation form is invisible here, because the Inspector CLI advertises
 * no elicitation capability, so `create_booking` takes its degrade branch —
 * which is precisely the branch claim 2 is about. Seeing the form needs the
 * interactive UI; the command is at the bottom of `verifyCall`.
 */

/** Where the built stdio entry point lives, relative to this compiled file. */
const SERVER_ENTRY = resolve(__dirname, 'travel-supply-stdio.js');

/**
 * How `npx` is reached, which is not the same on both platforms.
 *
 * On Windows the npm launcher is `npx.cmd`, and since Node's fix for
 * CVE-2024-27980 `spawnSync` **refuses to run a `.cmd` without a shell** — it
 * fails with `EINVAL` and an empty stdout, stderr and status, which looks
 * exactly like a server that answered nothing.
 */
const WINDOWS = process.platform === 'win32';

/**
 * One argument, safe to hand to `cmd.exe`.
 *
 * Quote anything that is not plainly a bare word, and escape the embedded quotes
 * rather than losing them. The version that quoted on whitespace alone was
 * sufficient until a tool argument became a JSON document, at which point `cmd`
 * stripped its double quotes and delivered an unparseable string with nothing to
 * indicate the shell had rewritten the request (§4.6.66).
 */
const quote = (arg: string): string =>
  /^[A-Za-z0-9._\-/:=]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`;

interface InspectorResult {
  ok: boolean;
  json: unknown;
  raw: string;
}

/**
 * Runs one Inspector CLI method and parses its answer.
 *
 * The output carries a deprecation banner ahead of the JSON, so the parse starts
 * at the first `{` rather than at the first byte.
 */
function inspect(method: string, ...args: string[]): InspectorResult {
  const argv = [
    '--yes',
    MCP_INSPECTOR_PACKAGE,
    '--cli',
    process.execPath,
    SERVER_ENTRY,
    '--method',
    method,
    ...args,
  ];

  // One command string under a shell on Windows, an argv array everywhere else.
  // Node deprecates (DEP0190) passing an args array *together with*
  // `shell: true`, because it concatenates without escaping.
  const result = WINDOWS
    ? spawnSync(['npx', ...argv].map(quote).join(' '), {
        encoding: 'utf8',
        windowsHide: true,
        shell: true,
      })
    : spawnSync('npx', argv, { encoding: 'utf8', windowsHide: true });

  const raw = `${result.stdout ?? ''}`;
  const start = raw.indexOf('{');

  if (result.status !== 0 || start === -1) {
    // `result.error` matters more than it looks: a spawn that never started
    // leaves stdout, stderr *and* status empty, so reporting only the streams
    // renders a launch failure as a silent "the server said nothing".
    const detail = [result.error?.message, raw, result.stderr]
      .filter(Boolean)
      .join('\n');

    return { ok: false, json: null, raw: detail };
  }

  try {
    return { ok: true, json: JSON.parse(raw.slice(start)), raw };
  } catch {
    return { ok: false, json: null, raw };
  }
}

/** Roughly what a description costs in the prompt. The ratio `verify:mapbox` uses. */
const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

let failed = false;

function report(label: string, detail: string, ok: boolean): void {
  console.log(
    `${ok ? '  ok  ' : ' FAIL '} ${label}${detail ? ` — ${detail}` : ''}`,
  );

  if (!ok) {
    failed = true;
  }
}

function section(title: string): void {
  console.log(`\n${title}\n${'─'.repeat(title.length)}`);
}

/**
 * A tool result's payload, from whichever half of the response carries it.
 *
 * **The asymmetry is a finding, not a convenience.** `tools/call` produces
 * `structuredContent` **only** for a tool that declares an `outputSchema`
 * (`@mastra/mcp/dist/index.js:35267-35297`); without one the result is
 * `JSON.stringify(result)` in a text block. The two searches declare none — a
 * tool that may suspend must return `undefined`, so a schema would make that
 * invariant load-bearing at a distance — so reading only `structuredContent`
 * here, as `verify-mcp-server.ts` does for `get_traveler_profile`, would report
 * every search as having answered nothing.
 */
function payloadOf(json: unknown): Record<string, unknown> {
  const result = json as {
    structuredContent?: unknown;
    content?: { text?: string }[];
  };

  if (
    result.structuredContent &&
    typeof result.structuredContent === 'object'
  ) {
    return result.structuredContent as Record<string, unknown>;
  }

  const text = result.content?.[0]?.text;

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * A decade out, for the reason `travel-supply.server.spec.ts` gives at its own
 * `STAY_QUERY`: the server reads the real clock and refuses a past check-in, so
 * the `2026-09-10` this was written with stopped working the day it passed. A
 * fixed far-future date stays in the last lead-time band for years, so the
 * catalogue's answers do not drift the way a today-relative date would make them.
 */
const CHECK_IN = '2036-09-10';

/** A search the seeded catalogue is known to answer. */
const STAY_ARGS = [
  '--tool-arg',
  'destination=Niš',
  '--tool-arg',
  `checkIn=${CHECK_IN}`,
  '--tool-arg',
  'nights=2',
  '--tool-arg',
  'guests=2',
];

function verifyTools(): void {
  section('tools/list');

  const { ok, json, raw } = inspect('tools/list');

  if (!ok) {
    report('tools/list', raw.slice(0, 400), false);
    return;
  }

  const tools = (
    json as {
      tools?: {
        name: string;
        description?: string;
        annotations?: Record<string, unknown>;
      }[];
    }
  ).tools;

  if (!tools || tools.length === 0) {
    report('tools/list', 'the server advertised no tools', false);
    return;
  }

  let tokens = 0;

  for (const tool of tools) {
    const cost = estimateTokens(tool.description ?? '');
    tokens += cost;
    console.log(`  ${tool.name.padEnd(24)} ~${cost} tokens`);
  }

  console.log(`  ${'total'.padEnd(24)} ~${tokens} tokens`);

  const advertised = new Set(tools.map((tool) => tool.name));

  // Reconciled against the constants, both ways. A missing tool is a capability
  // silently lost; an *extra* one is a tool nothing in the codebase names, which
  // on a write-capable server is the more interesting of the two.
  for (const expected of TRAVEL_SUPPLY_TOOL_IDS) {
    report(`advertises ${expected}`, '', advertised.has(expected));
    advertised.delete(expected);
  }

  report(
    'advertises nothing else',
    advertised.size > 0 ? `unexpected: ${[...advertised].join(', ')}` : '',
    advertised.size === 0,
  );

  // **Plan 05 §5's `[verify at install]` on tool annotations, on the wire.**
  // `MCPServer` copies `tool.mcp.annotations` onto the advertised spec
  // (`dist/index.js:35139-35140`). They are the spec's risk vocabulary — a
  // client uses them to decide what to confirm — so a field that silently
  // stopped being forwarded would cost a client that vocabulary with nothing
  // failing anywhere.
  const withAnnotations = tools.filter(
    (tool) => tool.annotations && Object.keys(tool.annotations).length > 0,
  );

  report(
    'forwards annotations on every tool',
    `${withAnnotations.length}/${tools.length}`,
    withAnnotations.length === tools.length,
  );

  const booking = tools.find((tool) => tool.name === CREATE_BOOKING_TOOL_ID);

  // The two that carry the spec's *warning* half, and the pair a client would
  // actually branch on before confirming anything.
  report(
    `${CREATE_BOOKING_TOOL_ID} is marked destructive and not read-only`,
    '',
    booking?.annotations?.destructiveHint === true &&
      booking?.annotations?.readOnlyHint === false,
  );

  const hold = tools.find((tool) => tool.name === HOLD_OPTION_TOOL_ID);

  report(
    `${HOLD_OPTION_TOOL_ID} is marked non-idempotent`,
    'two calls make two holds',
    hold?.annotations?.idempotentHint === false,
  );
}

function verifyResources(): void {
  section('resources/list + resources/read');

  const { ok, json, raw } = inspect('resources/list');

  if (!ok) {
    report('resources/list', raw.slice(0, 400), false);
    return;
  }

  const resources = (json as { resources?: { uri: string }[] }).resources ?? [];

  report(
    'lists at least one resource',
    `${resources.length} advertised`,
    resources.length > 0,
  );

  const advertised = new Set(resources.map((resource) => resource.uri));

  for (const expected of TRAVEL_SUPPLY_RESOURCE_URIS) {
    report(`advertises ${expected}`, '', advertised.has(expected));
  }

  const read = inspect('resources/read', '--uri', DESTINATIONS_RESOURCE_URI);

  const contents = (read.json as { contents?: { text?: string }[] })?.contents;
  const text = contents?.[0]?.text ?? '';

  report(
    `reads ${DESTINATIONS_RESOURCE_URI}`,
    `${text.length} chars`,
    read.ok && text.length > 0,
  );

  // The coverage a client needs before it can search anything: a destination
  // outside this list finds nothing, and the list is what says which they are.
  let destinationCount = 0;

  try {
    destinationCount =
      (JSON.parse(text) as { destinations?: unknown[] }).destinations?.length ??
      0;
  } catch {
    destinationCount = 0;
  }

  report(
    'the destinations document is a non-empty list',
    `${destinationCount} destinations`,
    destinationCount > 0,
  );

  // The read gate, from outside: `resources/read` matches the URI against what
  // `listResources` returned and refuses anything else *before*
  // `getResourceContent` runs. A URI shaped like a booking but naming none must
  // therefore fail rather than answer an error document.
  const unknown = inspect(
    'resources/read',
    '--uri',
    'supply://bookings/does-not-exist',
  );

  report(
    'refuses a booking URI it never enumerated',
    '',
    !unknown.ok ||
      JSON.stringify(unknown.json).includes('error') ||
      JSON.stringify(unknown.json).includes('Invalid'),
  );
}

function verifyResourceTemplates(): void {
  section('resources/templates/list');

  const { ok, json, raw } = inspect('resources/templates/list');

  if (!ok) {
    report('resources/templates/list', raw.slice(0, 400), false);
    return;
  }

  const templates =
    (json as { resourceTemplates?: { uriTemplate: string }[] })
      .resourceTemplates ?? [];

  // A *separate* handler from the one `resources/read` consults, which is why
  // the server advertises this template **and** enumerates a concrete URI per
  // booking. Advertising only the template would publish a shape no client can
  // read — the finding stage 5 of plan 03 turned on, holding on a second server.
  report(
    `advertises ${BOOKING_RESOURCE_TEMPLATE}`,
    '',
    templates.some(
      (template) => template.uriTemplate === BOOKING_RESOURCE_TEMPLATE,
    ),
  );
}

function verifyPrompts(): void {
  section('prompts/list + prompts/get');

  const { ok, json, raw } = inspect('prompts/list');

  if (!ok) {
    report('prompts/list', raw.slice(0, 400), false);
    return;
  }

  const prompts = (json as { prompts?: { name: string }[] }).prompts ?? [];
  const advertised = new Set(prompts.map((prompt) => prompt.name));

  for (const expected of TRAVEL_SUPPLY_PROMPTS) {
    report(`advertises ${expected}`, '', advertised.has(expected));
  }

  const filled = inspect(
    'prompts/get',
    '--prompt-name',
    CHOOSE_STAY_PROMPT,
    '--prompt-args',
    'destination=Lisbon',
  );

  const messages = (
    filled.json as { messages?: { content?: { text?: string } }[] }
  )?.messages;
  const text = messages?.[0]?.content?.text ?? '';

  report(
    `fills ${CHOOSE_STAY_PROMPT}`,
    text.slice(0, 60),
    filled.ok && text.includes('Lisbon'),
  );

  // The instruction that carries this phase's subject over a transport that
  // cannot pause: the agent gets selection as a *mechanism*, a third-party
  // client gets it as guidance, and the prompt is where that lives.
  report(
    'asks the client to let the traveller choose',
    '',
    /let me pick|do not choose for me/i.test(text),
  );
}

function verifyCall(): void {
  section('tools/call');

  // ── the claim that only a running subprocess can make ────────────
  //
  // If this ever hangs rather than failing, the binding has regressed to
  // `selection: 'suspend'` — there is no channel on a stdio `tools/call` for a
  // suspension to travel on, so the request would simply never be answered.
  const search = inspect(
    'tools/call',
    '--tool-name',
    SEARCH_STAYS_TOOL_ID,
    ...STAY_ARGS,
  );

  const searchPayload = payloadOf(search.json);
  const options = Array.isArray(searchPayload.options)
    ? (searchPayload.options as { id: string; availability: string }[])
    : [];

  report(
    `${SEARCH_STAYS_TOOL_ID} returns instead of suspending`,
    `${options.length} options`,
    search.ok && searchPayload.ok === true && options.length > 0,
  );

  const activities = inspect(
    'tools/call',
    '--tool-name',
    SEARCH_ACTIVITIES_TOOL_ID,
    '--tool-arg',
    'destination=Niš',
  );

  const activityPayload = payloadOf(activities.json);

  report(
    `${SEARCH_ACTIVITIES_TOOL_ID} returns a shortlist`,
    `${Array.isArray(activityPayload.options) ? activityPayload.options.length : 0} options`,
    activities.ok && activityPayload.ok === true,
  );

  // Only an available option can be reserved, and the catalogue deliberately
  // flags one of the four — so the id is picked rather than assumed.
  const bookable = options.find(
    (option) => option.availability === 'available',
  );

  if (!bookable) {
    report(
      'a bookable option was offered',
      'every option was flagged; the two calls below cannot run',
      false,
    );
    return;
  }

  const checked = inspect(
    'tools/call',
    '--tool-name',
    CHECK_AVAILABILITY_TOOL_ID,
    '--tool-arg',
    `optionId=${bookable.id}`,
    '--tool-arg',
    `checkIn=${CHECK_IN}`,
    '--tool-arg',
    'nights=2',
  );

  const checkedPayload = payloadOf(checked.json);

  report(
    `${CHECK_AVAILABILITY_TOOL_ID} re-quotes ${bookable.id}`,
    '',
    checked.ok && checkedPayload.ok === true,
  );

  const booked = inspect(
    'tools/call',
    '--tool-name',
    CREATE_BOOKING_TOOL_ID,
    '--tool-arg',
    `optionId=${bookable.id}`,
    '--tool-arg',
    `checkIn=${CHECK_IN}`,
    '--tool-arg',
    'nights=2',
    '--tool-arg',
    'guests=2',
  );

  const bookedPayload = payloadOf(booked.json);
  const booking = bookedPayload.booking as { status?: string } | null;

  // **The pair of evidence, on a second server.** `create_booking` carries
  // `requireApproval: true` and this write went through with nobody asked,
  // because the `tools/call` handler never reads that field. The other half is
  // `travel.agent.spec.ts`, which asserts the agent's copy of the same tool
  // *is* gated. Keeping both current is what stops the finding decaying into a
  // sentence in a document.
  report(
    `${CREATE_BOOKING_TOOL_ID} is accepted UNGATED with requireApproval set`,
    booking?.status ?? 'no booking returned',
    booked.ok && bookedPayload.ok === true && booking?.status === 'confirmed',
  );

  // **The booking is deliberately not read back.** Each `inspect()` spawns the
  // Inspector, which spawns a fresh server subprocess, so the in-memory store is
  // rebuilt between commands and the write above is already gone. That the
  // enumeration is genuinely dynamic — a booking becoming a readable resource
  // within one session — is proved by `travel-supply.server.spec.ts`, which
  // holds a single server across the whole file.
  //
  // The elicitation path is not exercised here either, and cannot be: the
  // Inspector CLI advertises no elicitation capability, so `create_booking`
  // takes its degrade branch and writes without asking — which is the behaviour
  // the check above confirms. Seeing the form needs the interactive UI:
  //
  //   npx @modelcontextprotocol/inspector@1.0.1 node dist/scripts/travel-supply-stdio.js
}

function main(): void {
  console.log('travel-supply MCP server');
  console.log(`  entry     ${SERVER_ENTRY}`);
  console.log(`  verifier  ${MCP_INSPECTOR_PACKAGE}`);
  console.log(
    '  note      the first run downloads the Inspector; later runs are seconds',
  );

  verifyTools();
  verifyResources();
  verifyResourceTemplates();
  verifyPrompts();
  verifyCall();

  section('result');

  if (failed) {
    console.log(
      '  Something the codebase names is not what the server advertises.',
    );
    console.log('  Reconcile src/mcp/travel-supply/travel-supply.constants.ts');
    process.exitCode = 1;
    return;
  }

  console.log(
    '  All three MCP primitives verified on a SECOND server by an independent client.',
  );
  console.log(`  Resources: ${DESTINATIONS_RESOURCE_URI},`);
  console.log(
    `             ${BOOKING_RESOURCE_TEMPLATE} (template + one entry per booking)`,
  );
  console.log(
    '  A search RETURNS here and SUSPENDS in the agent; a gated write is ungated here.',
  );
}

main();
