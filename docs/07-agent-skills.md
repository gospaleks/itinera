# 07 — Agent skills

> How third-party agent skills are installed, committed, and reconciled with this
> repository. Read before adding a skill, and before trusting one.
>
> Status: living document. Last updated 2026-08-16.

---

## 1. What a skill is here, and what it is not

A skill is packaged documentation that a coding agent loads on demand. The
Mastra skill exists because this project pins `@mastra/core@1.57.0` while the
framework ships several releases a week, and a model's training data describes
neither. It is a *source*, not an *authority*.

**A skill never overrides this repository's own documents.** `CLAUDE.md`, the
numbered documents in `docs/`, and the ADRs describe decisions taken here, with
reasons. A skill describes a framework in general, for a project that does not
exist. When they disagree, this repository wins and the disagreement is recorded
in §4 — because the next session will hit it too.

## 2. Installing one

```bash
npx skills add <repository-url> --skill <name>
```

The installer writes the real files to `.agents/skills/<name>/` and makes
`.claude/skills/<name>` point at them, so one copy serves every agent that
follows the skills specification.

**Normalise that before committing.** On Windows the pointer is a directory
junction, `core.symlinks` is `false`, and git walks straight through it: the
same files appear untracked under both paths, and committing both would store
every file twice and let the copies drift on a non-Windows clone.

```powershell
cmd /c rmdir ".claude\skills\<name>"          # removes the link, not the files
Copy-Item .agents\skills\<name> .claude\skills\<name> -Recurse
```

The installer also writes **`skills-lock.json`** at the repository root, naming
each skill's source and a `computedHash` of its content. Commit it, for the
reason `02-tech-stack.md` §4 gives for every other lockfile: it is what turns
"we use the Mastra skill" into a reproducible statement about *which* bytes.

`.agents/` is git-ignored; `.claude/skills/` is committed. That direction and not
the reverse: `.claude/skills/` is the path the tool reads, so a fresh clone has a
working skill with no setup step, on any platform. Committing `.agents/` instead
would leave a clone where the files are present and invisible — the worst outcome
for a repository whose premise is that the next session finds what it needs.

`.agents/` is reproducible at any time by re-running the install command. If that
recreates the link over the committed files, normalise again.

Verify with `/skills` **in a fresh session**. The agent's list of available
skills is built when a session starts, so one installed or normalised mid-session
will not resolve until the next one — an absence there is not evidence of a
broken skill. What actually decides discovery is on disk:
`.claude/skills/<name>/SKILL.md` with a `name:` in its frontmatter, and every
`references/…` path it links to present.

## 3. Installed

| Skill | Version | Source | Covers |
|---|---|---|---|
| `mastra` | 2.1.0 | `https://github.com/mastra-ai/skills` | Mastra agents, workflows, tools, memory, storage; API lookup, errors, migrations |
| `frontend-design` | — | `https://github.com/anthropics/skills` | Visual design direction, typography, avoiding templated defaults. Consulted **before** any styling work in phase 4 |
| `shadcn` | — | `https://github.com/shadcn-ui/ui` | shadcn/ui components, registries, presets, CLI. Ships with shadcn CLI v4 |
| `vercel-react-best-practices` | 1.0.0 | `https://github.com/vercel-labs/agent-skills` | React/Next.js performance rules from Vercel Engineering — 40+ rules, waterfalls, bundle size |

The three frontend skills were installed at plan 04 stage 0 (2026-08-16), which
is the phase that gives them something to apply advice to (§5). `frontend-design`
and `shadcn` carry no version in their frontmatter; `skills-lock.json` records a
`computedHash` for each, which is the reproducible statement about *which* bytes.

**The plan's source URL for `shadcn` was wrong and is corrected here**: it listed
`github.com/shadcn/ui`; the repository is `shadcn-ui/ui`. Plan 04 already caught
this as `[API DRIFT]`, and the installed skill confirms it.

### 3.1 How the Mastra skill finds the truth

Its priority order is worth knowing, because it is the reason the skill is safe
to trust on versions: embedded docs in `node_modules` first, which "match the
exact installed version"; then the installed source and type definitions; and the
remote `mastra.ai/llms.txt` **only when the packages are not installed**. It opens
by telling the reader that its own model's knowledge of Mastra "is likely
outdated or wrong."

Every `@mastra` package carries its own documentation: `dist/docs/SKILL.md`, a
`references/` directory, and `assets/SOURCE_MAP.json` mapping each export to the
file that declares it.

## 4. Where the skills disagree with this repository

Each row is a place a session would go wrong by following the skill literally.

| Skill | Its advice | What is true here |
|---|---|---|
| `mastra` | `ls node_modules/@mastra/` — all paths are relative to the repository root | **There is no root `node_modules` and no root `package.json`.** Backend and frontend are independent projects (`01-architecture.md` §2). Prefix every path with `backend/`, e.g. `backend/node_modules/@mastra/core/dist/docs/`. Following it literally finds nothing, concludes the packages are not installed, and falls through to remote docs — the exact version drift the skill exists to prevent |
| `mastra` | "Mastra requires ES2022 modules. CommonJS will fail." | False for this backend, which is CommonJS — no `"type": "module"`, `module: nodenext` resolving as CJS — and Mastra works. The evidence is the running application and a green suite. The claim is aimed at `create-mastra` scaffolds. Do not "fix" `tsconfig.json` on its authority; the only real friction was Jest, solved in `backend/jest.esm-interop.js` |
| `mastra` | `npm run dev`, then Mastra Studio on `http://localhost:4111` | Neither exists here. The script is `npm run start:dev`, and this project deliberately never mounts Mastra's own server — `adr/0002-first-party-agent-http-surface.md` |
| `shadcn` | Injects `` !`npx shadcn@latest info --json` `` into its own context as "Current Project Context", and every later instruction ("use the actual alias", "reference `isRSC`", "never assume `lucide-react`") reads from it | **That command must run inside `frontend/`.** From the repository root it answers `"config": null, "preset": null, "components": []` — verified 2026-08-16 — because `components.json` is in `frontend/`. A session that loads the skill from the root therefore gets an *empty* project context and no error, and will not know the base is Base UI, the icon library is HugeIcons, or which components exist. **The same root-path trap as the `mastra` row above**, and worth stating twice because the two skills fail identically and for the same structural reason: this repository has no root project |
| `shadcn` | `cli.md`'s `init` flag table is the full reference | It is not — the table omits flags the installed CLI has, including `--pointer`, which plan 04's pinned scaffold command uses. `npx shadcn@latest init --help` against the installed CLI (4.18.0) is the authority; the skill's table is a summary |
| `vercel-react-best-practices` | Rules are written for React **and Next.js**, and a large share concern Server Components, `app/` routing, `next/dynamic`, and server-side data fetching | This frontend is a **Vite SPA in React Router data mode** — no SSR, no RSC (`components.json` records `"rsc": false`). Take the client-side rules (bundle size, waterfalls, memoisation, list keys, context splitting) and ignore the Next-specific ones rather than inventing an equivalent |
| `vercel-react-best-practices` | Its index line: "`rendering-conditional-render` — Use ternary, not && for conditionals" | **The index overstates its own rule.** `rules/rendering-conditional-render.md` prescribes a ternary only *"when the condition can be `0`, `NaN`, or other falsy values that render"*, at `impact: LOW`, and its stated purpose is "prevents rendering 0 or NaN". The hazard is a **non-boolean operand**, not `&&`. This repository requires `&&` for a no-else branch with a boolean left operand (`06-frontend-conventions.md` §13.3), which satisfies the actual rule completely. Reading the index alone produced a house rule the owner did not want and nearly had it written into the conventions as a "deliberate departure" it was not — **read the rule file before recording a conflict with one** |
| `frontend-design` | "Make deliberate, opinionated choices about palette, typography and layout… take one real aesthetic risk", and §8 of `CLAUDE.md` calls it "consult BEFORE any styling work" | **Half of it applies and half does not, and the split is by *axis* rather than by screen.** The **palette and type are settled** — zinc/blue with `--chart-1…5`, Inter, semantic tokens only, `className` for layout — and a component that invented its own would look foreign inside its own screen. The skill's own restraint section is what governs there: spend boldness in one place and cut the rest. But **structure, hierarchy and the signature element are open**, and the owner asked for the skill to be used on them (2026-08-26). Use it for those, and always for its two universally applicable halves: the **writing** discipline (an action keeps its name through the flow, be specific rather than clever, failure and emptiness are direction rather than mood) and the **quality floor** (visible keyboard focus, reduced motion respected, responsive to the smallest width). Two worked examples are in `06` §14.11 and §14.12 — the second records a card rebuilt because the first version was too plain, and what "encode the thing rather than describe it" produced instead |
| `shadcn` | Its Critical Rules list is the operative reference for a component's API | The rules are sound but they are a *summary*; the registry source is the API. `spinner`'s hugeicons variant does not compile as shipped (typed `React.ComponentProps<"svg">`, whose `strokeWidth` is wider than `HugeiconsIcon`'s), which no rule in the skill would have predicted. Fetch `https://ui.shadcn.com/r/styles/base-vega/<name>.json` and read the source before writing against a component — that is what discharged plan 04's `[verify at install]` on the D8 port in one pass |

## 5. Planned, not yet installed

Added when their phase begins, not before — the same discipline `CLAUDE.md` §5.2
applies to documents.

*Nothing is currently pending.* Phase 4's three skills were installed at stage 0
and moved to §3; `frontend/` is now scaffolded, so they have code to apply advice
to. Any skill added later gets the §2 normalisation and, on first disagreement, a
row in §4.

### 5.1 One trap in the installer itself

`npx skills add` writes relative to the **current working directory** and does
not look for a repository root. Run from `backend/`, it creates
`backend/.agents/`, `backend/.claude/` and a second `backend/skills-lock.json`
that contains only the skills installed in that run — silently, with a success
message. This happened at stage 0 and was undone. Check `Get-Location` before
installing, and confirm afterwards that the repository root's `skills-lock.json`
still lists **every** skill, not just the new ones.
