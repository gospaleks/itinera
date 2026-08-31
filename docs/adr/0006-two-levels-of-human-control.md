# ADR-0006 — Give the agent two levels of human control: selection and approval

- **Status:** Accepted
- **Date:** 2026-08-26
- **Affects:** `docs/01-architecture.md` §3 (request flows),
  `docs/04-api-contract.md` §6.10–§6.11, `docs/06-frontend-conventions.md`
  §14.11, `docs/plans/05-travel-supply.md` decisions 4.2–4.4,
  `backend/src/agent/services/suspended-runs.service.ts`,
  `backend/src/agent/services/selections.service.ts`,
  `backend/src/agent/services/approvals.service.ts`,
  `backend/src/mcp/travel-supply/selection.ts`

## Context

Phase 3 gave this project one human-in-the-loop primitive. A tool declares
`requireApproval: true`, Mastra suspends the run before `execute`, the stream
carries the proposed arguments to the browser, and a second request answers yes
or no (`POST /agent/chat/approval`). It is what stands between the model and
every write this application performs, and `docs/05-security-model.md` names it —
alongside identity — as one of the two things that actually hold.

Phase 5 introduced a question that primitive cannot express.

A traveller asks for somewhere to stay. The catalogue answers with four options
that differ in price, neighbourhood, rating and one deliberate compromise. The
right interaction is *which of these?* — a choice among alternatives the system
generated, made by the only party entitled to make it.

`requireApproval` asks a different question. It asks **may I commit this?**, a
yes/no about an action already decided, and its answer type is a boolean. Forcing
selection through it means the model picks one option and the traveller ratifies
or rejects it — one card at a time, with the alternatives either invisible or
reduced to prose the model wrote about its own proposal. The thing being decided
would no longer be the choice; it would be the model's choice.

Three further facts shaped the answer, and all three were measured on the
installed bundle rather than read in documentation:

- **`@mastra/core@1.57.0` can pause a tool mid-execution and resume it later**,
  with the paused state in `mastra_workflow_snapshot` — the same table approvals
  already use, so no migration. Proven end to end with zero live model turns
  before any of it was built (`test/agent-suspend.e2e-spec.ts`).
- **The two pauses are not the same event on the wire.** An approval emits *two*
  v6 parts and mutates the tool part to `approval-requested`; a suspend emits
  *one* and never touches the tool part, because `ai@6`'s tool-part `state` union
  has no `suspended` member (CLAUDE.md §4.10.2).
- **A suspended run and an approval-pending run are distinguishable but not
  interchangeable.** On a `listSuspendedRuns` entry, `args` and `suspendPayload`
  are **mutually exclusive** (§4.10.3).

## Decision

**Selection is a tool suspend; commitment is `requireApproval`. They are two
primitives, answered on two routes, over one discovery service.**

`search_stays` suspends with the option list and is resumed through
`POST /agent/chat/resume` carrying the chosen id. `create_booking`,
`update_preferences` and `save_trip` are gated by `requireApproval` and are
answered through `POST /agent/chat/approval` with a boolean.

`SuspendedRunsService` is the single place a pending run is found — thread
ownership proved first, storage queried with the `resourceId` the JWT produced,
newest first. Each family keeps its **own predicate**, and both lead with
`requiresApproval`, because the two payload fields are mutually exclusive and a
shared predicate would silently skip every suspension.

## Alternatives considered

| Alternative | What it would have been better at | Why it was rejected |
|---|---|---|
| **One route with a discriminated body** (`{ kind: 'approval' \| 'selection', … }`) | Fewer routes, one client helper, one place to add a third primitive later | The branch exists either way and only moves inside the handler. The two bodies are validated against *different things*: an approval's boolean against nothing, a selection's `resumeData` against the paused tool's `resumeSchema` **and** against the option ids the run actually offered (§4.10.41). A single route would also make the OpenAPI response of one operation depend on a discriminator, which this API has nowhere else. |
| **Options as tool output; the choice as the next user message** — plan 05's own fallback if the suspend spine had not worked | No framework dependency at all, and it degrades to a plain chat product. It is also the only shape the MCP path can offer, so it would have made the two transports identical | The run *ends*, so the model must re-establish what it offered by reading the transcript, and the chosen id becomes **model-supplied** rather than checked against a snapshot. That inverts the property the whole design is for: the traveller's choice would reach the tool through the model's summary of it. Held in reserve through stage 0 and never spent. |
| **Live MCP elicitation** (`elicitInput`) | The protocol's own answer to exactly this, and it demonstrably works here — the Inspector UI renders the confirmation form (§4.6.31). A single mechanism would serve both primitives and both transports | There is no way to surface a form mid-stream in this application's chat UI: elicitation is a request from the *server* to the *client* on the MCP connection, out of band from the HTTP response being piped to the browser. Plan 03 decision 4.5 settled this, and it stands. It remains demonstrated at protocol level, which is what the thesis claims for it. |
| **`autoResumeSuspendedTools`** — Mastra resumes a suspended tool by extracting `resumeData` from the next user message | Free-text choice: *"uzmi treću"* would work with no cards at all, and it is what a person would say | Extraction rather than a deterministic answer, so what resumes the run is the lite model's reading of a sentence rather than a click on a known id. Also never applies to `requireApproval` tools, so it could only ever have served one of the two primitives. Recorded as further work. |
| **Both flags on one tool** (Mastra permits `requireApproval` *and* a suspend schema — "if either is true, the call pauses") | One tool could offer options and then gate the booking, halving the number of tools | Two questions in one call, with one snapshot and no way for the client to tell which is being asked. Selection and commitment are different tools here, which is also why the per-call `requiresApproval` branch is the right discriminator. |

## Consequences

**The second primitive costs nothing new at runtime.**
`effectiveToolSetRequiresSequentialExecution` already returned `true` because
`update_preferences` was in the set since phase 3, so `toolCallConcurrency` was
already 1 on every turn (§4.6.41). The general shape, now confirmed twice: the
**first** gated tool pays the systemic cost and each additional one is free, so
"should this pause?" is a per-tool UX question rather than a performance one.

**Selection cannot survive a reload the way approval does, and that asymmetry is
structural.** An approval mutates the tool part, so a history read returns it and
one predicate covers live and reloaded alike. A suspend mutates nothing and no
`data-*` part is persisted — confirmed in SQL, not inferred (§4.10.44) — so a
reloaded page has exactly two sources with no overlap: **live → the data part,
reloaded → `GET /agent/threads/{id}/pending-selection`**. The client therefore
*synthesises* the part it did not receive (`withPendingSelection`), so that there
is still one render branch. This is a real maintenance cost, and it is the price
of a primitive the SDK's type system does not model.

**Neither primitive exists on the MCP path, and one of them cannot.** A
`tools/call` handler validates arguments and calls `execute`; it never reads
`requireApproval` (§4.6.21) and cannot pause a run it does not own. So
`search_stays` **suspends in-process and returns over stdio** — one tool name,
two behaviours, chosen by what the transport can honour. That is the third
application of the ADR-0003 pattern, after the profile source and the trip link,
and it is the phase's clearest evidence that the pattern generalises.

**Reversing this is cheap in one direction and expensive in the other.**
Dropping selection back to the fallback (options as output) costs the tool and
the two routes and nothing else — the approval gate is untouched. Going the other
way, adding a third primitive, means a third predicate and a third route, which
the `SuspendedRunsService` seam already anticipates.

**What it commits the project to.** A pending run is found from storage and never
from process memory, so both primitives survive a redeploy and can be answered by
a different instance — and since there is no in-memory fast path, every answer
exercises that. And **the client never names the run.** It names a conversation;
the lookup is filtered by the `resourceId` the JWT produced. Answering somebody
else's pause has no field to travel through, which makes it unexpressible rather
than rejected — the same structural move `get_traveler_profile` makes by taking
no input at all.

## Thesis relevance

This is the phase's central claim and belongs in the **bounded autonomy /
human-in-the-loop** chapter. The argument to make is not "the system asks before
it writes", which is ordinary; it is that **an agent needs more than one kind of
human control, and which kind is a property of the question rather than of the
risk.** Selection is not a weaker approval — it is a different question with a
different answer type, and collapsing the two would have left the traveller
ratifying the model's choice while believing they had made their own.

The asymmetry on the MCP path belongs in the **transport and identity** chapter,
as the third instance of one theme: a run can pause in-process and cannot over
`tools/call`.

*Further work:* free-text selection through `autoResumeSuspendedTools`, live
elicitation surfaced in the chat UI, and multi-select for activities — cut from
stage 3 with the service already returning an array so that it is a second
registry entry rather than a change to the resume path.
