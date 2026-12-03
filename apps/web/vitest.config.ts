import { getViteConfig } from "astro/config";
import react from "@astrojs/react";

// Compiles .astro files so tests can render pages with Astro's container API.
// The config file is skipped, so the Cloudflare adapter never loads in tests.
export default getViteConfig({}, { configFile: false, integrations: [react()], logLevel: "error" });
