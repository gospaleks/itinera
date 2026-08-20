import { mergeConfig } from "vite"
import { defineConfig } from "vitest/config"

// The extension is explicit because Vite's native config loader — which becomes
// the default in a future major — warns on an extensionless relative import here.
import viteConfig from "./vite.config.ts"

// The smoke suite's configuration, merged onto the real build config rather
// than restating it. That is deliberate: the `@` alias and the React plugin are
// declared once, in vite.config.ts, so a spec resolves imports exactly the way
// the application does. A second alias table is a second thing to keep in step,
// and the failure when it drifts is a module resolving to something the build
// never sees.
//
// `server.proxy` comes along and is inert — no spec makes a network request.
// See src/test/setup.ts for why that is structurally true rather than a habit.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // jsdom, because every spec that renders needs a DOM. Vitest's default
      // environment is `node`, where `document` does not exist.
      environment: "jsdom",

      setupFiles: ["./src/test/setup.ts"],

      // Colocated specs are allowed by this glob but the suite keeps them in
      // src/test/ (conventions §3), so the folder law stays readable.
      include: ["src/**/*.test.{ts,tsx}"],

      // Tailwind is not under test and processing it would pull the whole CSS
      // pipeline into every run for nothing. A component's classes are strings
      // either way; nothing here asserts a computed style.
      css: false,

      // Vitest's default is 5 s, and `app.test.tsx` renders behind two dynamic
      // imports on a cold transform cache. Raised for the same reason the
      // backend's Jest configs sit at 30 s (`CLAUDE.md` §4.3): a first run pays
      // costs a warm one does not, and a timeout there reports as a missing
      // element rather than as a slow one.
      testTimeout: 20_000,

      // Deliberately NOT `globals: true`. `describe`/`it`/`expect` are imported
      // in each spec, which keeps `tsconfig.app.json` free of a `vitest/globals`
      // types entry and matches how the rest of this project is written. The one
      // thing globals would have installed for free — Testing Library's
      // auto-cleanup — is registered explicitly in setup.ts instead.
    },
  })
)
