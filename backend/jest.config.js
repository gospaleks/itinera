/**
 * Unit Jest configuration.
 *
 * Moved out of the `jest` key in `package.json` for the same reason
 * `test/jest-e2e.js` was never in there: Jest rejects unknown keys, so a
 * `_comment` in a JSON config prints a validation warning on every run, and
 * these settings need explaining more than they need to be terse.
 */
const esmInterop = require('./jest.esm-interop');

module.exports = {
  // Module resolution and transform are shared with the e2e configuration:
  // both suites import Mastra, and the settings that make that work are
  // explained once, in jest.esm-interop.js.
  ...esmInterop,

  rootDir: 'src',
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  collectCoverageFrom: ['**/*.(t|j)s'],
  coverageDirectory: '../coverage',

  // The same cold-start trap `test/jest-e2e.js` documents, and for the same
  // reason: these are not isolated unit tests. Rotation and single-use
  // enforcement are properties of the SQL, so the specs talk to the real
  // PostgreSQL (docs/03-backend-conventions.md §10) — and the password specs
  // spend ~57 ms in argon2 per hash on top. On a cold run the first database
  // connection and the first argon2 call land inside one test window and lose
  // the race against Jest's 5s default; every warm run afterwards passes.
  // Measured: five timeouts on the first run after `docker compose up`, none on
  // the second, with the suite itself finishing in under 8s either way.
  //
  // Unlike the e2e suite this one stays parallel. Its specs create their own
  // users and delete them by id, so they do not contend the way whole HTTP
  // flows sharing one SMTP server do.
  testTimeout: 30000,
};
