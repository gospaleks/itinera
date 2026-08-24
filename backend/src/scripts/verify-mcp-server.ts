import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { MCP_INSPECTOR_PACKAGE } from '../mcp/mcp.constants';
import {
  GET_TRAVELER_PROFILE_TOOL_ID,
  LIST_PAST_TRIPS_TOOL_ID,
  PREFERENCES_SCHEMA_RESOURCE_URI,
  PROFILE_RESOURCE_URI,
  SAVE_TRIP_TOOL_ID,
  TRAVEL_PROFILE_PROMPTS,
  TRAVEL_PROFILE_RESOURCE_URIS,
  TRAVEL_PROFILE_TOOL_IDS,
  TRIP_RESOURCE_TEMPLATE,
  TRIP_RESOURCE_URI_PREFIX,
  UPDATE_PREFERENCES_TOOL_ID,
} from '../mcp/travel-profile';

/**
 * Proves the `travel-profile` MCP server standards-compliant, using a client
 * that knows nothing about this project.
 *
 * **This is not a test and must never become one.** It spawns the real server as
 * a subprocess and drives it with MCP Inspector, downloaded from the registry —
 * neither belongs on the critical path of `npm test`, which must stay
 * network-free. It is the artifact behind plan 03 stage 2's Definition of Done:
 * `tools/list`, `resources/list` and `prompts/list` all non-empty, read and
 * called through an independent implementation of the protocol.
 *
 * **Why Inspector rather than our own `MCPClient`.** Driving our server with our
 * own client would prove the two agree with each other, which is the one thing
 * not in doubt. The claim worth making is that a third-party client implementing
 * spec revision 2025-11-25 can use this server without knowing anything about
 * it, and that needs a third party. `MCP_INSPECTOR_PACKAGE` explains why the
 * pinned line is `v1-latest` rather than `latest`.
 *
 * It reconciles what the server advertises against the constants the rest of the
 * codebase imports, and fails when they diverge — the same reason
 * `verify:mapbox` reconciles the allowlist. A renamed tool or a dropped resource
 * otherwise produces a smaller server whose only symptom is a client quietly
 * losing a capability.
 */

/** Where the built stdio entry point lives, relative to this compiled file. */
const SERVER_ENTRY = resolve(__dirname, 'travel-profile-stdio.js');

/**
 * How `npx` is reached, which is not the same on both platforms.
 *
 * On Windows the npm launcher is `npx.cmd`, and since Node's fix for
 * CVE-2024-27980 `spawnSync` **refuses to run a `.cmd` without a shell** — it
 * fails with `EINVAL` and an empty stdout, stderr and status, which looks
 * exactly like a server that answered nothing. So Windows gets `shell: true`,
 * and the arguments get quoted here because a shell would otherwise split the
 * entry path on any space in it.
 */
const WINDOWS = process.platform === 'win32';

/**
 * One argument, safe to hand to `cmd.exe`.
 *
 * **Whitespace is not the only thing that needs quoting, which stage 5 found the
 * hard way.** The original version quoted on `/\s/` alone, which was sufficient
 * while every argument was a path or a `key=value` of bare words. `save_trip`
 * takes a nested itinerary, so one argument is now a JSON document — and `cmd`
 * strips its double quotes, delivering `{destination:Ohrid,…}` to a parser that
 * quite reasonably rejects it. The symptom was a tool call that failed with no
 * indication that the shell had rewritten the request.
 *
 * So: quote anything that is not plainly a bare word, and escape the embedded
 * quotes rather than losing them. `\"` is what `cmd` passes through as a literal
 * quote inside a quoted string.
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
  // `shell: true`, because it concatenates without escaping — so where the shell
  // is unavoidable, the quoting is done here and the command is handed over
  // already assembled.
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

function verifyTools(): void {
  section('tools/list');

  const { ok, json, raw } = inspect('tools/list');

  if (!ok) {
    report('tools/list', raw.slice(0, 400), false);
    return;
  }

  const tools = (json as { tools?: { name: string; description?: string }[] })
    .tools;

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
  //
  // Driven by `TRAVEL_PROFILE_TOOL_IDS` rather than by a list written out here.
  // Stage 5 found the pair hard-coded, which had been harmless while it was a
  // pair and would have quietly stopped covering the two tools that stage added.
  for (const expected of TRAVEL_PROFILE_TOOL_IDS) {
    report(`advertises ${expected}`, '', advertised.has(expected));
    advertised.delete(expected);
  }

  report(
    'advertises nothing else',
    advertised.size > 0 ? `unexpected: ${[...advertised].join(', ')}` : '',
    advertised.size === 0,
  );
}

function verifyResources(): void {
  section('resources/list and resources/read');

  const { ok, json, raw } = inspect('resources/list');

  if (!ok) {
    report('resources/list', raw.slice(0, 400), false);
    return;
  }

  const resources =
    (json as { resources?: { uri: string; mimeType?: string }[] }).resources ??
    [];

  report(
    'resources/list is non-empty',
    `${resources.length} resource(s)`,
    resources.length > 0,
  );

  const advertised = new Set(resources.map((resource) => resource.uri));

  for (const uri of TRAVEL_PROFILE_RESOURCE_URIS) {
    report(`advertises ${uri}`, '', advertised.has(uri));
  }

  // One entry per saved trip, enumerated at run time rather than declared. Over
  // stdio these are the demo trips; the count is not asserted, because it moves
  // the moment somebody calls `save_trip` in the same session.
  const tripUris = [...advertised].filter((uri) =>
    uri.startsWith(TRIP_RESOURCE_URI_PREFIX),
  );

  report(
    'enumerates the saved trips',
    `${tripUris.length} trip resource(s)`,
    tripUris.length > 0,
  );

  // Every advertised URI must also be readable, the enumerated trips included.
  // They are separate handlers, and a resource that lists but does not read is
  // the shape of failure a `list` check alone cannot see.
  for (const uri of [...TRAVEL_PROFILE_RESOURCE_URIS, ...tripUris]) {
    const read = inspect('resources/read', '--uri', uri);
    const contents =
      (read.json as { contents?: { text?: string }[] } | null)?.contents ?? [];
    const text = contents[0]?.text ?? '';

    report(
      `reads ${uri}`,
      read.ok ? `${text.length} chars` : read.raw.slice(0, 200),
      read.ok && text.length > 0,
    );
  }

  // **A URI shaped like the template but naming no trip must fail**, which is
  // what proves the enumeration is the gate rather than the template. A server
  // that answered this would be serving trips by guessed id.
  const guessed = inspect(
    'resources/read',
    '--uri',
    `${TRIP_RESOURCE_URI_PREFIX}does-not-exist`,
  );

  report(
    'refuses a trip URI it did not enumerate',
    guessed.ok ? 'it answered, which it must not' : '',
    !guessed.ok,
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

  // **This is a separate handler from `resources/list`, and that is the point of
  // checking it separately.** `resources/read` consults the *enumeration* and
  // never the templates (`@mastra/mcp/dist/index.js:35366-35372` against
  // `:35409-35416`), so a server can advertise a template whose every read
  // fails. Both halves are verified here: the template is listed above, and the
  // concrete instances are read in `verifyResources`.
  report(
    `advertises ${TRIP_RESOURCE_TEMPLATE}`,
    templates.map((template) => template.uriTemplate).join(', '),
    templates.some(
      (template) => template.uriTemplate === TRIP_RESOURCE_TEMPLATE,
    ),
  );
}

function verifyPrompts(): void {
  section('prompts/list and prompts/get');

  const { ok, json, raw } = inspect('prompts/list');

  if (!ok) {
    report('prompts/list', raw.slice(0, 400), false);
    return;
  }

  const prompts =
    (json as { prompts?: { name: string; arguments?: unknown[] }[] }).prompts ??
    [];

  report(
    'prompts/list is non-empty',
    `${prompts.length} prompt(s)`,
    prompts.length > 0,
  );

  const advertised = new Set(prompts.map((prompt) => prompt.name));

  for (const name of TRAVEL_PROFILE_PROMPTS) {
    report(`advertises ${name}`, '', advertised.has(name));
  }

  // One `prompts/get` with its required argument, because the server validates
  // required arguments itself and a template that lists but cannot be rendered
  // would pass every check above.
  const rendered = inspect(
    'prompts/get',
    '--prompt-name',
    'plan_trip',
    '--prompt-args',
    'destination=Rome',
  );

  const messages =
    (rendered.json as { messages?: unknown[] } | null)?.messages ?? [];

  report(
    'renders plan_trip',
    rendered.ok ? `${messages.length} message(s)` : rendered.raw.slice(0, 200),
    rendered.ok && messages.length > 0,
  );
}

function verifyCall(): void {
  section('tools/call');

  const called = inspect(
    'tools/call',
    '--tool-name',
    GET_TRAVELER_PROFILE_TOOL_ID,
  );

  const structured = (
    called.json as { structuredContent?: { ok?: boolean } } | null
  )?.structuredContent;

  report(
    `calls ${GET_TRAVELER_PROFILE_TOOL_ID}`,
    called.ok ? '' : called.raw.slice(0, 300),
    called.ok && structured?.ok === true,
  );

  // The write, against the demo document. Over stdio there is no caller to scope
  // to and no approval gate — `requireApproval` is an agent-runtime concept the
  // MCP `tools/call` path never reads — which is exactly why the stdio entry
  // point is bound to a demo source and not to `UsersService`.
  const written = inspect(
    'tools/call',
    '--tool-name',
    UPDATE_PREFERENCES_TOOL_ID,
    '--tool-arg',
    'pace=packed',
  );

  const updated = (
    written.json as { structuredContent?: { updated?: string[] } } | null
  )?.structuredContent;

  report(
    `calls ${UPDATE_PREFERENCES_TOOL_ID} against the demo profile`,
    written.ok
      ? `updated: ${updated?.updated?.join(', ') ?? '—'}`
      : written.raw.slice(0, 300),
    written.ok && updated?.updated?.includes('pace') === true,
  );

  // The trip read, which takes no arguments at all — the same structural
  // statement `get_traveler_profile` makes about hard rule 4.
  const listed = inspect('tools/call', '--tool-name', LIST_PAST_TRIPS_TOOL_ID);

  const trips = (
    listed.json as {
      structuredContent?: { ok?: boolean; trips?: { uri: string }[] };
    } | null
  )?.structuredContent;

  report(
    `calls ${LIST_PAST_TRIPS_TOOL_ID}`,
    listed.ok
      ? `${trips?.trips?.length ?? 0} trip(s)`
      : listed.raw.slice(0, 300),
    listed.ok && trips?.ok === true && (trips.trips?.length ?? 0) > 0,
  );

  // The second write, and it is here for the same reason the first one is: to
  // show that a `requireApproval` tool reached over MCP runs **ungated**. That
  // is not a defect to be fixed — it is ADR-0003's second finding, and the
  // reason the stdio server is bound to demo sources. `travel.agent.spec.ts`
  // asserts the other half, that the agent's copy of this same definition is
  // gated; neither claim means anything without the other.
  //
  // `--tool-arg` sends flat `key=value` pairs, so the nested itinerary goes as
  // JSON on one argument. That is also a small check in itself: the Inspector
  // parses it and the server's own validation accepts it.
  const saved = inspect(
    'tools/call',
    '--tool-name',
    SAVE_TRIP_TOOL_ID,
    '--tool-arg',
    'title=Ohrid, kratko',
    '--tool-arg',
    'itinerary={"destination":"Ohrid","days":[{"day":1,"items":[{"title":"Samuil\'s Fortress"}]}]}',
  );

  const stored = (
    saved.json as {
      structuredContent?: { ok?: boolean; uri?: string };
    } | null
  )?.structuredContent;

  report(
    `calls ${SAVE_TRIP_TOOL_ID} against the demo trips, ungated`,
    saved.ok ? `stored at ${stored?.uri ?? '—'}` : saved.raw.slice(0, 300),
    saved.ok && stored?.ok === true,
  );

  // **The saved trip is deliberately *not* read back here.** Each `inspect()`
  // call spawns the Inspector, which spawns a fresh server subprocess, so the
  // demo trip source is rebuilt between calls and the write above is gone by the
  // time the next command runs. That the enumeration is genuinely dynamic — a
  // saved trip becoming a readable resource within one session — is proved by
  // `travel-profile.server.spec.ts`, which holds a single server across the
  // whole file, and by the interactive Inspector UI. What this script proves is
  // the part it can: the write is accepted, ungated, by a third-party client.
  //
  // The elicitation path is not exercised here, and cannot be: the Inspector CLI
  // advertises no elicitation capability, so both write tools take their degrade
  // branch and write without asking — which is the behaviour the two writes
  // above confirm. Seeing the form itself needs the interactive UI:
  //
  //   npx @modelcontextprotocol/inspector@1.0.1 node dist/scripts/travel-profile-stdio.js
}

function main(): void {
  console.log('travel-profile MCP server');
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
    console.log(
      `  Reconcile src/mcp/travel-profile/travel-profile.constants.ts`,
    );
    process.exitCode = 1;
    return;
  }

  console.log('  All three MCP primitives verified by an independent client.');
  console.log(
    `  Resources: ${PROFILE_RESOURCE_URI}, ${PREFERENCES_SCHEMA_RESOURCE_URI},`,
  );
  console.log(
    `             ${TRIP_RESOURCE_TEMPLATE} (template + one entry per trip)`,
  );
}

main();
