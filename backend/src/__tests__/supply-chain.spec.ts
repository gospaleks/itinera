import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Supply-chain tripwire for the June 2026 @mastra republishing incident
 * (docs/plans/02-agent-core.md §5): the weaponized versions added a single
 * dependency, `easy-day-js`, whose postinstall hook ran a dropper. The clean
 * versions installed here predate nothing — they were published after the
 * registry was remediated — but the lockfile is the artefact that decides
 * what an install produces, so the assertion lives against it and runs with
 * every test invocation. There is no CI pipeline in this repository; the test
 * suite is where mechanical claims get enforced.
 */
describe('dependency tree', () => {
  it('never contains easy-day-js', () => {
    const lockfile = readFileSync(
      join(__dirname, '..', '..', 'package-lock.json'),
      'utf8',
    );

    expect(lockfile).not.toContain('easy-day-js');
  });
});
