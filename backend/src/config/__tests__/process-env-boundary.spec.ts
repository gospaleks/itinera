import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * `process.env` is read in `src/config/` and nowhere else
 * (docs/03-backend-conventions.md §7). This spec makes the convention
 * mechanical: it walks every TypeScript source under `src/`, strips comments,
 * and fails on any remaining `process.env` outside the config directory.
 *
 * Static, not behavioural, on purpose — a runtime test can only prove the
 * paths it happens to execute, while the risk is a new file quietly reading
 * the raw environment and bypassing validation.
 */

const SRC_ROOT = join(__dirname, '..', '..');

function listTypeScriptFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listTypeScriptFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

/** Good enough for this codebase: no template literals containing `//`. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('process.env boundary', () => {
  it('is read only inside src/config/', () => {
    const offenders = listTypeScriptFiles(SRC_ROOT)
      .filter((file) => {
        const relativePath = relative(SRC_ROOT, file);
        return !relativePath.startsWith(`config${sep}`);
      })
      .filter((file) =>
        stripComments(readFileSync(file, 'utf8')).includes('process.env'),
      )
      .map((file) => relative(SRC_ROOT, file));

    expect(offenders).toEqual([]);
  });
});
