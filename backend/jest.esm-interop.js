/**
 * Jest settings that let the suites import Mastra.
 *
 * `@mastra/core` ships a CommonJS bundle that `require`s several ESM-only
 * packages. Node 24 resolves that through `require(esm)`, so `node dist/main`
 * and every script in `src/scripts/` run fine — this is purely a Jest
 * limitation, and the fix belongs in the test configuration rather than in the
 * application.
 *
 * Shared by `jest.config.js` and `test/jest-e2e.js` so the two cannot drift.
 *
 * ## The package list
 *
 * Derived by intersecting what `node_modules/@mastra/**\/*.cjs` requires with
 * the packages declaring `"type": "module"` and offering no `require` export
 * condition, then following their dependencies. Everything else Mastra reaches
 * for — `zod`, `croner`, `xxhash-wasm`, `@a2a-js/sdk`, `@isaacs/ttlcache`,
 * `@mastra/schema-compat` — ships a dual build and resolves normally.
 *
 * Two things make the list longer than a first look suggests:
 *
 * - **`main` is not evidence of a CommonJS build.** Under `"type": "module"`
 *   the file `main` points at is ESM as well, so the only reliable signal is
 *   the absence of a `require` export condition.
 * - **`escape-string-regexp` is here for its nested copies only.**
 *   `@sindresorhus/slugify` and `@sindresorhus/transliterate` each depend on
 *   v5, which is ESM, while the hoisted root copy is a CommonJS v4 that other
 *   packages use. The pattern below matches both, which is harmless.
 *
 * Re-derive the list when Mastra is upgraded. A new ESM-only dependency
 * surfaces as `SyntaxError: Unexpected token 'export'` naming the file, and the
 * stack trace names the package.
 */

const ESM_ONLY_DEPENDENCIES = [
  'p-map',
  'tokenx',
  'escape-string-regexp',
  '@sindresorhus/(slugify|transliterate)',
];

/**
 * `.mjs` is included because `tokenx` ships `dist/index.mjs`, and an extension
 * Jest does not resolve never reaches the transform in the first place.
 */
const moduleFileExtensions = ['js', 'mjs', 'json', 'ts'];

const transform = {
  '^.+\\.(ts|js|mjs)$': [
    'ts-jest',
    {
      // These overrides exist for the dependencies above, not for our own
      // sources: every `.ts` file here already resolves as CommonJS under
      // `module: nodenext`, because `package.json` declares no
      // `"type": "module"`. `resolvePackageJsonExports` is turned off only
      // because TypeScript rejects it alongside `moduleResolution: node`.
      tsconfig: {
        allowJs: true,
        module: 'commonjs',
        moduleResolution: 'node',
        resolvePackageJsonExports: false,
      },
    },
  ],
};

/**
 * Narrow by design: a blanket `node_modules` exception would transform every
 * dependency on every run, for four packages' worth of benefit.
 */
const transformIgnorePatterns = [
  `/node_modules/(?!(${ESM_ONLY_DEPENDENCIES.join('|')})/)`,
];

module.exports = {
  moduleFileExtensions,
  transform,
  transformIgnorePatterns,
};
