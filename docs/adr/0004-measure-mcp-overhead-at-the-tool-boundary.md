# ADR-0004 — Measure MCP overhead at the tool boundary, not across an agent turn

- **Status:** Accepted
- **Date:** 2026-08-14
- **Affects:** `docs/plans/03-mcp-integration.md` stage 4, `docs/eval/`,
  `backend/src/scripts/eval-mcp.ts`, `backend/src/mcp/eval/`

## Context

Plan 03 stage 4 is the thesis's headline empirical result: the same upstream
service reached natively and over MCP, with transport isolated. The plan
specifies what to record — "latency per call (native REST vs MCP round-trip),
token overhead of MCP tool descriptions injected into the prompt vs the native
tool description, success/error parity" — and names `mastra_ai_spans` as the
data source. It does not say where in the stack the stopwatch goes, and that
choice determines whether the result means anything.

Three facts about this system constrain the answer, and all three were verified
rather than assumed.

**An agent turn is dominated by the model, and the model is not deterministic.**
A turn spends one lite-model call on the scope classifier, then one or more chat
generations, and the tool call itself is a small fraction of the wall clock.
Worse, the model decides *whether* to call a tool and *which* — measured: with
both `convert_currency` and `frankfurter_convert` in the set, it chose the
native tool on 4 turns out of 4, so the MCP path produced no span at all.

**The model is quota-metered, and the quota is tight.** `gemini-3.6-flash` on
the free tier allows 5 requests a minute and 20 a day. A protocol needing N
repetitions per arm to produce a median and a p95 cannot run against it. Phase 2
already recorded what happens when a measurement outruns a provider's limits:
`eval:scope`'s first version scored the rate limiter as classifier accuracy and
reported a clean 70%.

**Span timestamps are coarser than the thing being measured.**
`mastra_ai_spans` has no duration column; latency is `endedAt - startedAt` at
millisecond resolution, against a difference of tens of milliseconds.

Against that, one property makes the *token* half of the measurement uniquely
good at the turn level and impossible below it: `usage.inputTokens` on a
`model_generation` span is counted by the provider's own tokeniser. No
character-counting heuristic can substitute for it — and, as it turned out, the
heuristic this repository already uses is wrong by a factor of 2.5.

## Decision

Measure at three boundaries rather than one, and let each answer only what it
can answer honestly.

**Latency is measured at the tool boundary** — `execute` called directly, with
no model — using `performance.now()`, with the two arms interleaved A/B/A/B
inside one wall-clock window and cold separated from warm. A third arm times the
*unwrapped* MCP tool, so this project's own wrapper overhead is attributed to
the wrapper rather than to MCP.

**Token cost is measured at the turn boundary**, from `usage.inputTokens` on the
first `model_generation` span of a turn, across two agent configurations that
differ *only* in whether one MCP tool is in the resolved set.

**Parity is not timed at all.** Each case runs once per arm and the two answers
are compared on value, on what each can tell the user, and on how each reports a
refusal.

## Alternatives considered

| Alternative | Why it was rejected |
|---|---|
| **Time whole agent turns, both arms** | The honest thing it measures is "how long does a conversation take", which is dominated by the model and confounded by tool-choice non-determinism, step count and the free-tier quota. It is *better* at realism — a reader wants to know what a user feels — so the turn figure is still reported, as secondary context with its noise stated. It is not the headline. |
| **Read latency only from `mastra_ai_spans`** | What the plan literally asks for. Rejected as the *primary* source on resolution (milliseconds against a ~78 ms effect) and on availability (a tool called directly emits no span at all). Spans are still read, and they carry what only they can: the span **type**, which separates the arms for free. |
| **Estimate token cost from string lengths** | Deterministic, free, and needs no model — genuinely attractive. Rejected because it is an estimate presented as a measurement, and the measurement disagrees with it by 2.5×. The static figure is still computed and published *beside* the measured one, which is what exposed the discrepancy. |
| **Give the agent only the MCP tool, by adding a knob to `createTravelAgent`** | Would let the turn-level comparison force the MCP path. Rejected because it puts an experiment-only switch in production code to work around a result — the model preferring the native tool — that is itself worth reporting. The harness instead runs one extra, clearly separated turn that names the tool, kept out of the token comparison. |
| **Ship the MCP twin in the agent's toolset** | Would make "the agent consumes two external MCP servers" a runtime fact rather than an experimental one. Rejected: the twin is strictly worse at the same job (it cannot report which date its rate is for), two tools for one job cost every user ~594 prompt tokens per turn, and the model's choice between them is not something the prompt controls — so the experiment would lose control of which path a conversion takes. |

## Consequences

**Easier.** The headline number is deterministic, costs no quota, and can be
re-run as often as the upstream's fair-use policy allows. The wrapper's cost is
separated from MCP's, so neither is blamed for the other. And because layers 1
and 3 need no model, `npm run eval:mcp -- --skip-agent` reproduces most of the
result on a machine with no API key at all.

**Harder.** The result is three tables rather than one number, and a reader has
to be told which boundary each was taken at — which is what `docs/eval/README.md`
exists for. Layer 2 remains quota-bound and cannot be re-run freely; the harness
therefore refuses to publish a token comparison when either arm produced fewer
usable turns than expected, rather than reporting a degraded one.

**Committed to.** Any future native-vs-MCP claim in this project uses the same
three-layer split, so figures stay comparable across stages. And the
chars-per-token finding is now load-bearing: `estimateTokens` in
`verify:mapbox` and `verify:mcp-server` stays at 4 chars per token for
continuity, but every figure it produces must be read as a floor.

**Cost of reversing.** Low. The layers are independent functions in one script;
dropping to a single turn-level measurement would delete code rather than
restructure it. What would not come back cheaply is the evidence — the arms'
separation is only visible because they were measured apart.

## Thesis relevance

Chapter "Empirical evaluation". This ADR is the answer to the question the
protocol invites at a defence — *why did you not simply time the agent?* — and
the answer is stronger for being backed by the measurement that would have gone
wrong: the model chose the native tool on every turn, so a turn-level-only
protocol would have produced a comparison in which the MCP arm never ran.

It also carries a secondary result worth stating in its own right: the
chars-per-token heuristic that the MCP literature and this repository both use
for "tool description cost" understates a serialised tool definition by about
2.5×, because a JSON Schema is not prose.
