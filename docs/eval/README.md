# `docs/eval/` — measured results

> What this directory is for, what has been measured, and how to reproduce it.
>
> Status: living document. Last updated 14 August 2026.

---

## 1. Why this directory exists

Two claims in this thesis are empirical rather than architectural, and an
empirical claim that lives only in a chat transcript is not a result. This
directory holds the numbers, the protocol that produced them, and enough context
to defend both.

Generated artefacts here are **generated** — `native-vs-mcp.md` and
`native-vs-mcp.csv` are written by `npm run eval:mcp` and carry a
"do not hand-edit" header. This file is the hand-written companion: it says what
the numbers mean, which is the part a regenerated table cannot carry.

| Experiment | Script | Artefacts |
|---|---|---|
| Native REST vs MCP, same upstream service | `npm run eval:mcp` | `native-vs-mcp.md`, `native-vs-mcp.csv` |
| Scope-guardrail accuracy | `npm run eval:scope` | console only — 29/30, recorded in `CLAUDE.md` §4.5.54 |

Both live outside `npm test`, for the same reason: they are network-bound,
quota-metered, and non-deterministic day to day. `npm test` stays offline.

---

## 2. The native-vs-MCP experiment

### 2.1 What is being compared, and why this pair

Frankfurter v2 is the only upstream service in this system reachable **two ways**:

- the native `convert_currency` tool calls `https://api.frankfurter.dev/v2/rates`
  over REST (`src/agent/tools/frankfurter.ts`), and
- the official `lineofflight/frankfurter-mcp` twin at
  `https://mcp.frankfurter.dev/` proxies the same v2 API over Streamable HTTP.

Holding the upstream constant is what makes transport the only variable. Mapbox
cannot play this role — there is no native twin of it in the codebase, so a
Mapbox comparison would be measuring two different services.

**The twin is not shipped.** It is registered by the harness and never by
`buildMcpServers`, for reasons §2.4 and §2.5 turn out to substantiate: it is
strictly worse than the native tool at the same job, and having both in one
prompt costs every user tokens for a capability the model does not choose.

### 2.2 Protocol

Three layers, because "how much does MCP cost?" is three different questions.
The reasoning for splitting them — and specifically for *not* measuring at the
agent-turn boundary — is [ADR-0004](../adr/0004-measure-mcp-overhead-at-the-tool-boundary.md).

| Layer | Measures | Method |
|---|---|---|
| 1 | transport latency | `execute` called directly, no model. Cases interleaved A/B/A/B in one wall-clock window; N repetitions; cold and warm reported separately; timed with `performance.now()` |
| 2 | prompt-token cost | two agent configurations differing **only** in whether `frankfurter_convert` is in the tool set, answering identical prompts; read from `mastra_ai_spans` |
| 3 | functional parity | one call per case per arm, compared on value, on date fidelity, and on how each reports a refusal |

Three arms are timed in layer 1, not two: **`native`**, **`mcp`** (the tool as
the agent receives it, through `wrapMcpTools`) and **`mcp-raw`** (the same tool
straight off `MCPClient`). Without the third, this project's own wrapper
overhead would be reported as the cost of MCP.

Fixture: `backend/src/mcp/eval/currency-eval-set.ts` — eight cases, each chosen
for a specific way two paths over one service can still differ. No case converts
a currency into itself, because the native tool short-circuits an identical pair
with no HTTP at all.

### 2.3 Layer 1 — transport (2026-08-14, 10 reps)

| arm | warm median | warm p95 | cold median |
|---|---|---|---|
| native (REST) | **29.8 ms** | 31.4 ms | 30.9 ms |
| mcp (wrapped) | **108.0 ms** | 112.3 ms | 111.3 ms |
| mcp-raw | 109.0 ms | 114.2 ms | 107.2 ms |

**MCP costs ~3.6× the native call — about +78 ms per lookup.** That is the
headline number, and it is what a proxy hop plus JSON-RPC framing plus a second
TLS connection buys you.

**This project's wrapper is free.** `mcp` and `mcp-raw` differ by ~1 ms, well
inside the spread, so the deadline race, the budget accounting and the two
awaited progress writes cost nothing measurable. Worth stating because the
wrapper is the piece a reader would suspect.

Cold and warm barely differ for MCP, and the connect handshake is separate:
`connect + tools/list` took **363 ms**, which includes the 3 s Streamable-HTTP →
SSE negotiation window not being needed.

### 2.4 Layer 2 — prompt tokens (2026-08-14)

Both arms answered the **same** two prompts with the **same** native tools. The
only difference was one extra tool in the resolved set.

| arm | tools in prompt | definitions serialised | input tokens (median of 2 turns) |
|---|---|---|---|
| native | 4 | 3 598 chars | **3 141.5** |
| mcp | 5 | 4 527 chars | **3 735** |

**One MCP tool costs ~594 prompt tokens on every turn**, for a tool whose
description alone is ~53 tokens.

That gap is the interesting part. **929 chars of extra tool definition became
~594 tokens — a ratio of 1.57 chars per token.** This repository's
`estimateTokens` helper, used by `verify:mapbox` and `verify:mcp-server`,
assumes **4.0**. A serialised tool definition is JSON: braces, quotes, colons
and schema keywords, most of them a token each, nothing like prose.

**So every token figure this project has published is an underestimate of
roughly 2.5×.** `verify:mapbox` reports the four-tool Mapbox allowlist at
"~328 tokens per turn"; the real cost is closer to **800**, and the ~2 400 quoted
for all 29 tools is closer to **6 000**. The figures are not corrected in place —
they are consistent within their own method, and re-deriving them needs a run of
this experiment per tool set — but they must be read as a floor, not an estimate.

**The model chose the native tool every time.** With both `convert_currency` and
`frankfurter_convert` available, all four measured turns called the native one.
That is the measured form of the argument against shipping the twin: a
duplicated capability is pure prompt cost with no behavioural benefit, and which
of the two wins is not something the prompt controls. It also meant the MCP path
emitted no span at all, which is why the harness runs one extra turn that names
the tool explicitly — kept out of the token comparison, and confirming that an
MCP tool records as **`mcp_tool_call`**, not `tool_call`, end to end.

> **The generated table currently shows layer 2 as `(skipped)`.** The figures
> above came from a full run earlier the same day; the final regeneration was
> `--skip-agent`, because the daily model quota was spent by then and a
> quota-degraded layer 2 is worse than an absent one. The spans persist, so the
> numbers are re-derivable without re-running anything — the SQL is in §3, and
> the two arms are the `eval-mcp-native-…` and `eval-mcp-mcp-…` resource ids.
>
> **Reproducing layer 2 needs daily quota headroom.** `gemini-3.6-flash` on the
> free tier allows **5 requests a minute and 20 a day**, measured — three times
> tighter than the lite model `eval:scope` paces for. The harness refuses to
> publish a token comparison when either arm produced fewer usable turns than
> expected, rather than reporting a median over one turn against a median over
> two. An early version did exactly that and printed a confident, wrong
> "0.66 chars per token" with a tick beside it.

### 2.5 Layer 3 — parity (2026-08-14)

| case | native | mcp | Δ | note |
|---|---|---|---|---|
| eur-rsd | 23 490.00 | 23 490.00 | 0 | |
| rsd-eur | 212.75 | 212.75 | 0 | |
| eur-usd | 115.49 | 115.49 | 0 | |
| usd-rsd | 50 850.00 | 50 850.00 | 0 | |
| **eur-jpy** | 25 351.06 | 25 351.00 | **−0.0577** | JPY has no minor units; the twin rounds upstream |
| **eur-rsd-weekend** | 23 488.00 | 23 488.00 | 0 | native reports the rate is from **2026-08-08**; the twin cannot say |
| eur-rsd-2025 | 23 480.00 | 23 480.00 | 0 | |
| **eur-xyz** | — | — | — | see below |

Three findings, and none of them is about speed:

1. **The values agree.** Both arms genuinely reach the same v2 rates, including
   RSD in both directions. The parity claim holds, so the latency comparison is
   comparing like with like.
2. **The twin loses the rollback.** Frankfurter publishes nothing on a Saturday
   and answers with the last earlier figure. The native tool surfaces `date`
   against `requestedDate` and says so; MCP `convert` returns
   `{ amount, currency }` and has nowhere to put it. The numbers agree and the
   *user* is told less — a fidelity loss invisible to any latency measurement.
3. **The twin leaks upstream internals on failure.** For an unpublished code:
   - native — `"EUR" or "XYZ" is not a currency code this service publishes rates for.`
   - mcp — `Error: Frankfurter API 422: {"status":422,"message":"invalid currency: XYZ"}`

   The MCP text carries the upstream status and its raw JSON body. It reaches
   the model verbatim, because `classifyMcpError`'s `http` branch cannot key on
   a field that MCP does not carry (CLAUDE.md §4.6.17).

### 2.6 A finding about the upstream, not about MCP

The first run drove all eight cases — including the deliberately invalid one —
ten times each with no pause. Frankfurter answers the first few invalid-currency
requests in ~130 ms and then progressively stalls them:

| arm | first invalid calls | last four |
|---|---|---|
| native | 54–99 ms | 8 002, 8 008, 8 011, 8 017 ms — its own `TOOL_HTTP_TIMEOUT_MS` ceiling, exactly |
| mcp-raw | 126–290 ms | 12 975, 13 493, 17 973, **25 298 ms** |
| mcp (wrapped) | 125–326 ms | 3 600, 6 719, 8 006, 8 013 ms — `MCP_TOOL_TIMEOUT_MS`, exactly |

The stalling then bled into three neighbouring *valid* calls. So the run was
measuring a fair-use policy and reporting it as transport latency.

Two things follow. The protocol was corrected — error cases are now measured
**once** and repetitions cover only the cases expected to succeed, with a 250 ms
pause between iterations — and the corrected run has zero unexpected failures.

And, incidentally, **the per-call deadline earned its keep in a live run**. An
unwrapped MCP tool held a request open for 25 seconds; the wrapped one was
abandoned at 8. Until now that behaviour was only ever asserted in a unit spec
against a deliberately uncooperative fake.

---

## 3. Reproducing

```bash
docker compose up -d          # from the repository root
cd backend && npm run db:migrate   # layer 2 writes spans to the dev database

npm run eval:mcp -- --probe        # reconnaissance only: advertised tools,
                                   # token costs, raw success and failure shapes
npm run eval:mcp -- --skip-agent   # layers 1 and 3; no model, no quota
npm run eval:mcp                   # all three layers
```

Flags: `--reps=N` (layer 1 repetitions, default 10), `--agent-reps=N` (layer 2
repetitions per prompt per arm, default 1), `--skip-agent`, `--probe`.

The span queries can be re-run by hand; the rows persist:

```sql
select "spanType", name, "entityId",
       extract(epoch from ("endedAt" - "startedAt")) * 1000 as ms
  from mastra_ai_spans
 where "resourceId" like 'eval-mcp-%'
   and "spanType" in ('tool_call', 'mcp_tool_call')
 order by "startedAt";
```
