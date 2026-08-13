# ADR-0003 — Expose the custom MCP server over stdio against demo data, and give the agent its tools in-process

- **Status:** Accepted
- **Date:** 2026-08-13
- **Affects:** `CLAUDE.md` hard rule 4; `docs/01-architecture.md` §3.2, §3.3;
  `docs/02-tech-stack.md` §5; `docs/plans/03-mcp-integration.md` §4.1, §4.2,
  stage 2 and stage 7; `backend/src/mcp/travel-profile/`,
  `backend/src/scripts/travel-profile-stdio.ts`,
  `backend/src/agent/agents/travel.agent.ts`

## Context

Phase 3's central claim is that this project both *consumes* and *exposes*
capabilities over MCP. Stage 1 delivered the consuming half. Stage 2 delivers the
exposing half: `travel-profile`, a server carrying all three MCP primitives —
tools, resources and prompts — over the traveller's saved preferences.

The design question is not how to write the server. It is who it may serve, and
the answer is forced by three findings, each verified against the installed
packages rather than taken from documentation.

**1. stdio carries no per-request identity, and the runtime confirms it.** A
stdio subprocess receives environment variables once, at spawn; there is no
`Authorization` header and no per-call auth channel. `@mastra/mcp` makes the
consequence concrete: for every MCP request it constructs a **fresh**
`RequestContext` populated from the transport's `extra`
(`@mastra/mcp/dist/index.js:36511`, `createProxiedRequestContext`), so
`MASTRA_RESOURCE_ID_KEY` — the key `createAgentRequestContext(user)` sets from a
verified JWT, and the only channel by which identity legitimately enters this
system (ADR-0002) — is *never* present on that path. Mastra's own escape hatch,
`mapAuthInfoToUser`, reads `extra.authInfo`, which only an HTTP transport
populates.

Passing a user id as a tool argument would close the gap and is forbidden:
`CLAUDE.md` hard rule 4 puts it out of reach permanently, and for good reason —
it is a cross-tenant read one hallucinated string wide.

**2. `requireApproval` does not exist on the MCP path.** The obvious mitigation
for exposing a *write* tool is Mastra's approval gate. It does not apply.
`requireApproval` is an agent-runtime concept: it pauses a run and emits a
`tool-call-approval` chunk. Nothing in `@mastra/mcp`'s `tools/call` handler reads
the field — the handler validates arguments
(`dist/index.js:35169`) and calls `execute` (`:35256`). A write tool reached over
MCP is therefore ungated by construction, whatever the tool declares.

**3. Registering the server on the Mastra instance does nothing the plan
expected.** Plan 03 stage 2 asks for `new Mastra({ mcpServers: { … } })`, on the
stated reasoning that it is what lets "the agent consume its tools with full
`requestContext`". It is not. Registration stores the object
(`@mastra/core/dist/mastra-Qdk2LI3v.js:845`) and attaches no transport; it cannot
mount a route, because ADR-0002 removed `MastraModule`. What gives the agent
tools is `Agent({ tools })`. The two are unrelated.

## Decision

The tool *definitions* are written once and parameterised by a
`TravelProfileSource` — a two-method interface over the preferences document.
Two bindings exist, in two files, and which one a process gets is decided by what
that process imports:

- **The agent** gets `createUserProfileSource(usersService)`. Identity comes from
  `MASTRA_RESOURCE_ID_KEY`; an absent caller yields `null` and the tool declines
  rather than falling back to anything.
- **The stdio entry point** gets `createDemoProfileSource()`, an in-memory
  document. It serves Inspector and third-party interop demonstrations, and it is
  the *only* transport the custom server is exposed on.

The stdio process has **no import path** to `UsersService`, to Drizzle or to
`pg`. That is enforced statically by
`src/mcp/travel-profile/__tests__/stdio-entrypoint.spec.ts`, which walks the
transitive import closure — the same mechanical-claim-as-a-spec pattern as
`process-env-boundary.spec.ts`.

The server is **not** registered on the Mastra instance. `update_preferences` is
exposed on the MCP server but withheld from the agent's toolset until stage 3
wires the approval gate and the resume path.

Streamable HTTP exposure is deferred to stage 7 or to further work.

## Alternatives considered

| Alternative | Why it was rejected |
|---|---|
| One tool object over the real data, exposed on both paths — the literal reading of plan 03 §4.2 | The stdio process would then hold a database connection and serve whichever row a heuristic chose. There is no correct choice: stdio identifies nobody. It also puts an ungated write tool (finding 2) over real user data. |
| One tool object that branches at runtime — demo data when no caller is identified | Makes "stdio never serves real data" a conditional that a later refactor can invert, with no test able to prove the negative for code not yet written. The two-source split makes it a property of the module graph instead. |
| Register the real-data server on the Mastra instance anyway, for `listMCPServers()` | Buys a truthful accessor with no caller in `src/`, and pays for it by placing an ungated write tool in the runtime. A hazard with no consumer is worse than an absence. |
| Skip stdio; expose the custom server over Streamable HTTP now (stage 7 early) | This is the design that genuinely solves identity — `startHTTP()` plus first-party JWT middleware setting `req.auth`, mapped through `mapAuthInfoToUser`. It also drags in the MCP authorization surface from revision 2025-11-25: Protected Resource Metadata, `WWW-Authenticate` challenges, OAuth client registration. That is a phase of work, not a stage, and none of it is what the thesis is measuring. |
| Consume our own server over stdio from the agent, so the agent really speaks MCP to it | Would make the "consumes its own server over MCP" claim literally true, and would immediately break hard rule 4: the connection is one subprocess shared by every user, and nothing on it can say who is asking. |

What is given up, stated for the defence: the agent does **not** reach
`get_traveler_profile` over the protocol. It calls the same tool object directly.
The MCP server is a genuine, standards-compliant surface — proven by MCP
Inspector with the agent switched off — but in the running application it is a
surface for *other* clients, not the path this application's own agent takes.
Claiming otherwise would be the easy dishonesty here, and it is worth naming
before somebody at the defence does.

## Consequences

- **Easier.** The stdio server needs no NestJS container, no database and no
  configuration: `node dist/scripts/travel-profile-stdio.js` and it is up.
  Inspector connects in seconds, which makes the compliance artifact cheap to
  regenerate, and `npm run verify:mcp-server` reconciles what the server
  advertises against the constants the rest of the codebase imports.
- **Harder.** Every user-scoped capability now has to be written against
  `TravelProfileSource` rather than against `UsersService` directly, and any
  future tool has to decide what it means for a caller that cannot be identified.
- **Committed to.** Identity still enters the agent runtime through exactly one
  function. Stage 2 adds a second *reader* of that key — a tool's `execute` — but
  no second writer.
- **Reversing it** is cheap in one direction and not the other. Adding the HTTP
  transport later is additive: the tools, resources and prompts are unchanged, and
  only the source binding and an auth middleware are new. Going the other way —
  making the stdio server serve real users — is not reversible so much as
  forbidden.
- The demo document is a *feature* of the thesis demo, not a placeholder. It is
  filled in rather than empty, so `resources/read` shows a shape that carries
  meaning.

**Revisit when** stage 7 is attempted, or when `@mastra/mcp` honours
`requireApproval` on the `tools/call` path. The second would not change the
identity argument — stdio still identifies nobody — but it would remove the
sharpest reason the *write* tool must stay off real data.

## Thesis relevance

Chapter on transport and identity under MCP. This is the concrete form of a
general problem in the specification: MCP's three transports differ in what
identity they can carry, and the primitive that makes a server *useful*
multi-tenant — per-request authorization — is available on exactly one of them.
The project's resolution, splitting the *definition* of a capability from the
*data it is bound to*, is a reusable answer to a question the specification
leaves to implementers, and it lets the same server be simultaneously a
compliance artifact and a production capability without being both at once.

It also supplies a second, sharper instance of the ADR-0002 theme: a framework's
security-shaped setting (`requireApproval`) that is silently inert on one of the
paths a reader would expect it to cover.

Sources: [MCP specification revision 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25),
[Mastra MCPServer reference](https://mastra.ai/reference/tools/mcp-server),
[MCP Inspector](https://github.com/modelcontextprotocol/inspector), and the
line-level references to the installed packages quoted above.
