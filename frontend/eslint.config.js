import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // Registry-owned source. `npx shadcn add` writes these files and will
    // rewrite them on update, so a lint error here is not ours to fix in the
    // file — and the scaffold ships one out of the box: every shadcn component
    // exports its `cva` variants beside the component itself, which is exactly
    // what react-refresh/only-export-components forbids. Disabling the rule for
    // this directory keeps `npm run lint` meaningful instead of permanently red.
    // Everything else still applies, so a genuine type or hooks error is caught.
    files: ['src/components/ui/**/*.{ts,tsx}'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
])
