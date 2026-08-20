import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// The dev server proxies /api/v1 to the backend so the browser sees one origin,
// which is why VITE_API_URL is the relative "/api/v1" rather than an absolute URL.
//
// The reason is NOT the refresh cookie, though plan 04 stage 0 says it is. That
// cookie is sameSite: 'strict' (backend src/modules/auth/refresh-cookie.ts), and
// a site is a registrable domain — the port is not part of it — so localhost:5173
// and localhost:3000 are the same site and the cookie travels either way. The
// backend also already lists http://localhost:5173 in CORS_ORIGINS.
//
// The real reason is X-Thread-Id. Under CORS a script may read only the seven
// safelisted response headers unless the server sends Access-Control-Expose-Headers,
// and the backend's enableCors() sets no exposedHeaders. Cross-origin, therefore,
// res.headers.get('X-Thread-Id') is null — silently, with no error — and the whole
// thread-capture contract (CLAUDE.md §4.7.1) breaks. Same-origin dev traffic is
// never subject to CORS, so the header is simply readable.
//
// Deployment is out of scope for phase 4, but this is a constraint on it: serve
// both from one origin, or add exposedHeaders: ['X-Thread-Id'] to the backend.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // `import.meta.dirname` rather than `__dirname`: this file is ESM, and
      // Vite's native config loader warns on the CommonJS global. Still through
      // `path.resolve`, because a URL's `pathname` on Windows carries a leading
      // slash ("/D:/…") that no file-system call accepts.
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    proxy: {
      "/api/v1": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
})
