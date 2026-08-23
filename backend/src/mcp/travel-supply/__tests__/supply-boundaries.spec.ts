import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * The two static rules that keep the supply feature replaceable.
 *
 * Both are written **before the code they guard exists**, which is the point.
 * `simulation/` arrives in plan 05 stage 1 and the catalogue's determinism is
 * stage 1's central claim; a boundary spec written afterwards is a boundary
 * that was already crossed once. These pass trivially today and fail the moment
 * the rule is broken, which is the only ordering that works.
 *
 * Static rather than behavioural, for the reason `process-env-boundary.spec.ts`
 * gives: a runtime test proves only the paths it happens to execute, while the
 * risk here is a *new file* — one nobody thinks of as part of the supply
 * feature — reaching past the seam or reaching for `Math.random`.
 */

const SRC_ROOT = join(__dirname, '..', '..', '..');
const SUPPLY_DIR = join('mcp', 'travel-supply');

function listTypeScriptFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listTypeScriptFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

/**
 * Good enough for this codebase: no template literal contains `//`.
 *
 * Not tidiness — necessity. Both rules below are *discussed* in prose in half a
 * dozen files, this one included, and every one of those sentences would be a
 * false positive. The same reason `pathLiteralBoundary.test.ts` strips first on
 * the frontend.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/**
 * The shipped supply code — specs excluded.
 *
 * **The exclusion is necessary, and it was found by the scan failing on
 * itself.** The determinism rule is about the simulation, and a spec is not the
 * simulation: it is not shipped, it does not generate a price, and it has to be
 * able to *name* the forbidden call in a test description. Without this filter
 * the first thing this file reports is its own `it(...)` title, which is a false
 * positive that teaches the next person to weaken the rule rather than the
 * spec.
 */
const supplyFiles = () =>
  listTypeScriptFiles(join(SRC_ROOT, SUPPLY_DIR))
    .filter((file) => !file.includes(`${sep}__tests__${sep}`))
    .map((file) => ({
      path: relative(SRC_ROOT, file),
      source: stripComments(readFileSync(file, 'utf8')),
    }));

describe('the travel-supply boundaries', () => {
  it('has files to scan', () => {
    // A guard on the guard, the same one `tool-schema-portability.spec.ts`
    // opens with: a renamed directory would otherwise make both rules below
    // pass over an empty list and report that nothing is wrong.
    expect(supplyFiles().length).toBeGreaterThan(0);
  });

  /**
   * The catalogue is deterministic under `SEED`, and that is the claim the
   * thesis makes about why this is a *simulation* rather than a mock: the same
   * query returns the same result on any machine, so a figure can cite the seed
   * it was produced with.
   *
   * One `Math.random()` anywhere under this directory makes that false, and
   * makes it false *quietly* — nothing fails, prices simply stop reproducing,
   * and the failure surfaces as a demo that does not match its recording.
   */
  it('uses no Math.random anywhere in the supply feature', () => {
    const offenders = supplyFiles()
      .filter(({ source }) => /\bMath\s*\.\s*random\b/.test(source))
      .map(({ path }) => path);

    expect(offenders).toEqual([]);
  });

  /**
   * Nothing under `simulation/` may read the wall clock.
   *
   * The twin of the rule above, and it protects the same claim from the other
   * side. A `new Date()` or a `Date.now()` inside the catalogue makes its
   * answers depend on *when* they were asked, which breaks reproducibility just
   * as thoroughly as an unseeded draw and is even harder to see: the specs still
   * pass, until one of them straddles midnight.
   *
   * The current time reaches the simulation as `SupplyContext.now`, injected by
   * the caller and quantised to whole UTC days by `calendar.ts`. That injection
   * is also what lets `pricing.spec.ts` hold a check-in still and move *only*
   * the clock, which is the single-variable experiment the lead-time claim needs.
   *
   * `new Date(iso)` and `new Date(Date.UTC(...))` are how `calendar.ts`
   * legitimately builds dates, so the pattern matches an **empty** argument list
   * only.
   */
  it('reads no wall clock anywhere in the simulation', () => {
    const offenders = supplyFiles()
      .filter(({ path }) => path.includes(`${sep}simulation${sep}`))
      .filter(({ source }) =>
        /\bnew\s+Date\s*\(\s*\)|\bDate\s*\.\s*now\s*\(/.test(source),
      )
      .map(({ path }) => path);

    expect(offenders).toEqual([]);
  });

  /**
   * Nothing outside `mcp/travel-supply/` may import the simulation.
   *
   * The repository owner's constraint is that the simulated catalogue is the
   * part most likely to be swapped for a real provider after the defence, so it
   * is reachable through `SupplySource` and through nothing else. A single
   * import of `simulation/` from a tool, a controller or a spec turns a
   * one-line swap into a refactor, and it would do so without breaking
   * anything — which is exactly the kind of erosion a static rule catches and a
   * code review does not.
   */
  it('is the only directory that may import the simulation', () => {
    const offenders = listTypeScriptFiles(SRC_ROOT)
      .filter(
        (file) => !relative(SRC_ROOT, file).startsWith(`${SUPPLY_DIR}${sep}`),
      )
      .filter((file) =>
        // Matches the **specifier**, not an import form, and the first draft
        // matched `from '...'` — which the negative control walked straight
        // past, because a side-effect `import '...'` has no `from`. Nor does
        // `require(...)`, nor a dynamic `import(...)`. A boundary check that
        // only knows one of four spellings is a boundary check that will one
        // day be green for the wrong reason.
        /['"][^'"]*travel-supply\/simulation/.test(
          stripComments(readFileSync(file, 'utf8')),
        ),
      )
      .map((file) => relative(SRC_ROOT, file));

    expect(offenders).toEqual([]);
  });
});
