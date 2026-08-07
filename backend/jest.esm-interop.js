/**
 * Jest settings that let the suites import and *run* Mastra.
 *
 * Shared by `jest.config.js` and `test/jest-e2e.js` so the two cannot drift.
 *
 * ## Why this exists
 *
 * Two separate problems, one fix.
 *
 * 1. `@mastra/core`'s CommonJS bundle requires several ESM-only packages
 *    (`p-map`, `tokenx`, `@sindresorhus/slugify`). Node 24 resolves those
 *    through `require(esm)`, so the built application and every script run
 *    unmodified; Jest's own module registry does not.
 * 2. Executing an agent makes Mastra resolve part of its model pipeline with a
 *    dynamic `import()`. Inside Jest's VM that throws
 *    `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG`, and Mastra reports it as
 *    "Exhausted all fallback models" — a message that points at the model
 *    rather than at the test runner, which is what makes it expensive to
 *    diagnose.
 *
 * Both are fixed by running Jest with `--experimental-vm-modules`, which the
 * `test` and `test:e2e` scripts do by invoking `node` directly rather than the
 * `jest` binary, so the flag travels on every platform without `cross-env`.
 *
 * ## Why there is no transform allowlist any more
 *
 * An earlier version of this file transpiled those ESM-only packages to
 * CommonJS with a hand-maintained `transformIgnorePatterns` exception. That
 * fixed problem 1 and could not fix problem 2, and the two are incompatible:
 * with VM modules enabled Jest loads `p-map` as real ESM, so a CommonJS
 * translation of it fails with `ReferenceError: exports is not defined`.
 *
 * Leaving `node_modules` untransformed is therefore both the simpler and the
 * only workable option — and it removes a package list that had to be
 * re-derived after every Mastra upgrade.
 */

/** `.mjs` because some ESM-only dependencies ship only that extension. */
const moduleFileExtensions = ['js', 'mjs', 'json', 'ts'];

const transform = {
  '^.+\\.ts$': 'ts-jest',
};

module.exports = {
  moduleFileExtensions,
  transform,
};
