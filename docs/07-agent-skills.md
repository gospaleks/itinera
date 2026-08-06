# 07 — Agent skills

> How third-party agent skills are installed, committed, and reconciled with this
> repository. Read before adding a skill, and before trusting one.
>
> Status: living document. Last updated 2026-08-07.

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

## 5. Planned, not yet installed

Added when their phase begins, not before — the same discipline `CLAUDE.md` §5.2
applies to documents. `frontend/` is still empty, so these would supply generic
advice with nothing to apply it to.

| Skill | Command | Add when |
|---|---|---|
| `frontend-design` | `npx skills add https://github.com/anthropics/skills --skill frontend-design` | Phase 4, with the first frontend code |
| `shadcn` | `npx skills add https://github.com/shadcn/ui --skill shadcn` | Phase 4, once shadcn/ui is actually in use |

Each gets the §2 normalisation and, on first disagreement, a row in §4.
