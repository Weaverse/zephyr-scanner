import { defineConfig } from "astro/config";
import tailwind from "@astrojs/tailwind";
import react from "@astrojs/react";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  site: "https://isyourstoreagentready.com",
  // Every page renders in the Pages Function so the middleware can 301 the
  // old zephyr.build hosts. With no static index.html, Pages has nothing to
  // fall back to for unknown paths, so they get the real 404 page.
  output: "server",
  adapter: cloudflare({
    platformProxy: { enabled: true },
  }),
  // The site keeps no sessions. Without a driver, @astrojs/cloudflare 12 turns
  // them on, stored in a KV namespace bound as SESSION, which the Pages project
  // doesn't have. unstorage's null driver stores nothing and needs no binding.
  session: { driver: "null" },
  // Astro 5 turns this on by default and answers cross-site POSTs to a page with
  // a 403, where Astro 4 rendered the page. The site acts on no form posts, so
  // it keeps Astro 4's behavior.
  security: { checkOrigin: false },
  integrations: [tailwind({ applyBaseStyles: false }), react()],
  vite: {
    resolve: {
      // The Cloudflare adapter points react-dom/server at the browser build. In
      // React 19 that build creates a MessageChannel as it loads, a global that
      // Workers only have from compatibility date 2025-08-15. React's own build
      // for Workers (server.edge) doesn't need it. An array, so this alias comes
      // before the adapter's.
      alias: [{ find: "react-dom/server", replacement: "react-dom/server.edge" }],
    },
    server: {
      port: 4321,
    },
  },
});
