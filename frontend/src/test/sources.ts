/**
 * Every application source file, as text, for the two static boundary scans.
 *
 * ## Why `import.meta.glob` rather than `node:fs`
 *
 * The backend's equivalent (`process-env-boundary.spec.ts`) walks the directory
 * with `readdirSync`, which is the right tool there. Here it would mean giving
 * `tsconfig.app.json` the `node` types so a spec under `src/` can call
 * `import.meta.dirname` — and that would put `process`, `Buffer` and the rest of
 * Node's globals in scope for **every component in the application**, which is a
 * much bigger hole than the one the scan closes.
 *
 * `import.meta.glob` is typed by `vite/client`, which `src/` already has, and it
 * reads through the same resolver the build uses. The cost is that the sources
 * are inlined into the test module, which for a project this size is nothing.
 *
 * ## What is deliberately not scanned
 *
 * `src/test/**` — a spec's fixtures legitimately contain API paths and route
 * literals, because asserting on them is the job. Scanning the scanner would
 * make every one of its own examples an offence.
 *
 * `src/components/ui/**` and `src/hooks/**` are **not** excluded, though both
 * are registry-owned (conventions §2.2). Neither reads configuration nor knows
 * an application path, so an offence there would be a real finding — most likely
 * a generated component that needs the same `LOCAL EDIT` treatment
 * `ui/spinner.tsx` and `ui/toast.tsx` already carry.
 */

const modules = import.meta.glob("/src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>

/** `[path, source]` pairs, path being repository-root-relative (`/src/…`). */
export function appSources(): [string, string][] {
  return Object.entries(modules)
    .filter(([path]) => !path.startsWith("/src/test/"))
    .sort(([a], [b]) => a.localeCompare(b))
}

/**
 * Removes block and line comments.
 *
 * Copied in spirit from the backend's version, and it carries the same caveat:
 * good enough for this codebase because no template literal here contains `//`.
 * It is what makes the scans read *code* rather than prose — several files
 * discuss the very patterns being searched for, and without this every one of
 * them would be a false positive.
 */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
}
