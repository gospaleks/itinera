# Architecture Decision Records

> How decisions are recorded in this repository, and when a decision earns a file
> of its own.
>
> Status: living document. Last updated 2026-08-01.

---

## 1. Why this directory exists

Most rationale in this project already lives inline, next to what it explains:
the ORM choice is argued in `02-tech-stack.md` §3.1, the token design in
`01-architecture.md` §4.2. That is the right place for it — a reader asking
"why Drizzle?" is already reading the technology document.

An ADR is for the decisions that inline rationale handles badly:

- it **spans documents**, so putting it in any one of them hides it from the others;
- it **reverses or supersedes an earlier decision**, and the reasoning for the
  change matters as much as the new state;
- it answers a **"why didn't you do X?"** question that the code alone will never
  answer, and that is likely to be asked at the defence.

The last point is why this directory exists in a thesis repository specifically.
An oral defence is an interrogation of alternatives not taken, and a decision
whose rationale was never written down is indistinguishable from an accident.

## 2. When *not* to write one

- **Do not migrate existing inline decision records into ADRs.** The records in
  `02-tech-stack.md` §3 are well placed. Moving them creates two locations for
  the same knowledge and a stale copy within a week.
- **Do not write an ADR for a decision with no alternative.** "Use TypeScript
  strict mode" is a convention; it belongs in `03-backend-conventions.md`.
- **Do not write one for a reversible implementation detail.** If changing your
  mind costs an afternoon, it is not architecture.

If in doubt, put the rationale inline and move it into an ADR later if it starts
being repeated across documents.

## 3. Mechanics

- File name: `NNNN-<kebab-case-slug>.md`, numbered sequentially from `0001`,
  never renumbered.
- **Status** is one of `Proposed`, `Accepted`, `Superseded by ADR-NNNN`.
- **ADRs are append-only.** An accepted ADR is never edited to say something
  different; a new ADR supersedes it, and the old one gets a `Superseded by`
  line and stays in place. The record of having changed your mind is the point.
- Register a new ADR in the index in §5 below.
- If an ADR changes what a numbered document says, update that document in the
  same commit and link to the ADR from it.

## 4. Template

```markdown
# ADR-NNNN — <title in the imperative: "Use X for Y">

- **Status:** Proposed | Accepted | Superseded by ADR-NNNN
- **Date:** YYYY-MM-DD
- **Affects:** <which documents and which parts of the system>

## Context

The forces at play: the constraint, the requirement, or the problem that made a
decision necessary. Facts, not preferences. State what was true at the time —
this section is deliberately not updated later.

## Decision

What was decided, stated in one or two sentences, in the active voice.

## Alternatives considered

| Alternative | Why it was rejected |
|---|---|
| … | … |

Be honest about what each alternative would have been better at. A comparison
in which the chosen option wins on every axis is not a comparison, and it reads
as one at a defence.

## Consequences

What becomes easier, what becomes harder, and what this commits the project to.
Include the cost of reversing it later.

## Thesis relevance

Where this argument appears in the thesis, if it does — which chapter, and
whether it belongs in *Further Work*. Omit the section if the decision is purely
operational.
```

## 5. Index

| ADR | Title | Status |
|---|---|---|
| [0001](0001-no-database-lookup-when-verifying-an-access-token.md) | Verify an access token from its signature alone, without a database lookup | Accepted |
| [0002](0002-first-party-agent-http-surface.md) | Build the agent HTTP surface as first-party controllers, not `@mastra/nestjs` | Accepted |
| [0003](0003-stdio-first-custom-mcp-server.md) | Expose the custom MCP server over stdio against demo data, and give the agent its tools in-process | Accepted |
| [0004](0004-measure-mcp-overhead-at-the-tool-boundary.md) | Measure MCP overhead at the tool boundary, not across an agent turn | Accepted |
| [0005](0005-treat-mcp-tool-results-as-untrusted-input.md) | Treat MCP tool results as untrusted input, and mark them deterministically | Accepted |
| [0006](0006-two-levels-of-human-control.md) | Give the agent two levels of human control: selection and approval | Accepted |
| [0007](0007-one-registrable-domain-for-the-deployed-system.md) | Deploy the frontend and the API under one registrable domain | Accepted |
| [0008](0008-release-from-dev-with-one-workflow.md) | Release from `dev` with one workflow, and version every release from its commits | Accepted |
| [0009](0009-scale-the-api-to-zero-on-container-apps.md) | Run the API on Azure Container Apps and let it scale to zero | Accepted |
