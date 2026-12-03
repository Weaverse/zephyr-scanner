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
  integrations: [tailwind({ applyBaseStyles: false }), react()],
  vite: {
    server: {
      port: 4321,
    },
  },
});
