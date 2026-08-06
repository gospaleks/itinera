/**
 * End-to-end Jest configuration.
 *
 * A `.js` file rather than JSON so these notes can live next to the settings
 * they explain — Jest rejects unknown keys, so a `_comment` in a JSON config
 * prints a validation warning on every run.
 */
const esmInterop = require('../jest.esm-interop');

module.exports = {
  // Module resolution and transform are shared with the unit configuration:
  // both suites import Mastra, and the settings that make that work are
  // explained once, in jest.esm-interop.js.
  ...esmInterop,

  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '.e2e-spec.ts$',

  // These specs talk to the real PostgreSQL and the real Mailpit in docker
  // compose. Jest's 5s default is a cold-start trap: the first run opens the
  // first database connection and the first SMTP connection inside a single
  // test window and loses the race, then passes on every warm run afterwards.
  // 30s is generous on purpose — a genuinely hanging dependency still fails,
  // just not flakily.
  testTimeout: 30000,

  // Serial, because the spec files share one database and one SMTP server.
  // Running them in parallel is contention rather than speed: registration
  // dispatches a verification email per account, and enough of those in flight
  // at once starve the readiness probe's SMTP check until it times out.
  // Measured: 5.8s serial against a 63s parallel run that failed.
  maxWorkers: 1,
};
