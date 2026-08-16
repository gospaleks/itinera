# ADR-0005 — Treat MCP tool results as untrusted input, and mark them deterministically

- **Status:** Accepted
- **Date:** 2026-08-16
- **Affects:** `docs/05-security-model.md`, `docs/plans/03-mcp-integration.md`
  stage 6, `backend/src/agent/guardrails/tool-result-shield.processor.ts`,
  `backend/src/agent/agents/travel.agent.ts`

## Context

Plan 03 stage 6 asks for tool poisoning to be documented "with the project's
mitigations", and lists among them that "tool responses are treated as untrusted
and can be filtered by the existing input/output processors".

That was not true of this repository, in a way worth stating precisely because
it is easy to believe otherwise:

- The scope classifier is an **input** processor. Input processors run once per
  turn inside `prepare-memory-step`, before any tool has been called
  (CLAUDE.md §4.6.37), so it has never seen a tool result and cannot.
- Mastra's own `PromptInjectionDetector` is also input-only — it implements
  `processInput` and nothing else — so adopting it would not have closed the gap
  either.
- `wrapMcpTools` bounds how long an MCP call may take, how many may run in a
  turn, and what a failure says. It has never inspected a *successful* result.

So text written by a third party reached the model with no marking of any kind.
That is the runtime half of the trust gap OWASP describes for MCP tool
poisoning: descriptions are reviewed once at connect time, and responses go
straight into context with no equivalent check.

`@mastra/core@1.57.0` turns out to provide a hook for exactly this —
`processToolResult`, which runs after `execute` returns and before the result
enters the message list or the next model call. Its own documentation says to
use it to "scan tool output for prompt injection"
(`dist/processors/index.d.ts:675-697`).

The question this ADR settles is *what to put on that hook*, and it spans the
security document, the plan, and the agent's system prompt — which is why it is
a file rather than a comment.

## Decision

**Mark, deterministically, and do not claim it is a boundary.**

A tool result from any tool the agent did not construct itself gains one key,
`untrustedContent`, carrying a single sentence saying the content is data and
not instructions; the system prompt carries a matching paragraph telling the
model what to do when text inside a result tries to instruct it.

Four properties are part of the decision, not of the implementation:

1. **Trust is an allowlist of this project's own tool ids** — the two native
   tools and the four travel-profile tools — rather than a list of known MCP
   servers. Unknown means untrusted.
2. **It marks rather than filters.** The injected text stays in the result.
3. **It preserves the result's shape**, adding a key to a plain object rather
   than nesting the payload.
4. **It never throws and never aborts a turn.**

## Alternatives considered

**A model-based detector on each tool result** — Mastra's
`PromptInjectionDetector` pattern, applied on the output side. Rejected on
three counts, in increasing order of seriousness. It costs a lite-model call per
*tool call*, on the critical path of a streaming reply. It consumes quota this
project measurably does not have — the chat tier is 5 requests a minute and 20 a
day (CLAUDE.md §4.6.50), and the lite tier is already spent on the scope
classifier for every turn. And its fail-open behaviour is worse here than for
scope: an unavailable classifier answers an off-topic question, while an
unavailable detector admits an attack — at exactly the moment an attacker who
noticed the dependency would arrange one.

**Filtering or stripping the suspicious text.** Rejected because a filter is a
pattern an attacker rewrites around, and because removing the text removes the
user's ability to be told what the third party tried to do. Marking keeps the
evidence in the conversation where a person can see it.

**Aborting the turn via `abort()` on the hook.** Available — a tripwire from
`processToolResult` emits a tripwire chunk and drops the step. Rejected because
refusing an entire answer over a rude sentence in a hotel listing is a worse
outcome than relaying it with a marker, and because the chunk would arrive at
`withFixedRefusal`, which exists to explain a *scope* refusal and would explain
this one wrongly.

**Doing nothing in Phase 3, and writing the whole chapter in Phase 6.** This was
the plan's own hedge (risk 10, "minimal demo in Phase 3"). Rejected narrowly:
the hook is a few dozen lines and no model, so the cost of building it is far
below the cost of a thesis that describes a mitigation it did not implement.
The *evaluation* of it does stay in Phase 6.

## Consequences

**The marked result is persisted and streamed, and that is not optional.** The
runtime reads the processor's mutation back out of the message list and
overwrites the outgoing chunk's payload with it
(`agent-Dj30gJa3.js:24271-24272`), and the same value is then written to the
message list. So there is no variant that marks the model's copy alone: the
client sees the marker, `mastra_messages` stores it, and every later turn in
that conversation replays it. This is why the notice is one sentence rather than
a paragraph.

**The defence is honest about its own weakness.** `docs/05-security-model.md`
§5 states in those words that this is a prompt-level hint and not a boundary,
and that the boundaries which hold are identity (hard rule 4) and approval. A
reader who takes only the shield away from this project has taken the wrong
thing.

**Its failure mode is silent.** If a model obeys an injected instruction anyway,
nothing logs and nothing fails; the assistant simply says something it should
not have. That is inherent to a prompt-level control, and it is the strongest
argument for the Phase 6 measurement rather than against the mitigation.

**One override exists, and only one caller may use it.**
`shieldToolResults: false` reaches `createTravelAgent` through
`MastraModelOverrides`, because `npm run demo:injection` has to run each attack
with the shield and without it — a before/after cannot be measured from one arm.
It defaults to the protected direction, so forgetting it is safe, and nothing in
`src/` and no spec passes it.
