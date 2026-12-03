import type { Check } from "./types.js";
import { blockOf, blockedResult, fetchText } from "./util/http.js";

export const sitemapCheck: Check = {
  id: "sitemap-xml",
  name: "sitemap.xml present and valid",
  category: "discoverability",
  severity: "important",
  async run(ctx) {
    const url = new URL("/sitemap.xml", ctx.origin).toString();
    const res = await fetchText(ctx, url);
    const block = blockOf(res);
    if (block) return blockedResult(block);
    if (res.status !== 200) {
      return {
        passed: false,
        score: 0,
        detail:
          res.status === 404 || res.status === 410
            ? `sitemap.xml not found (HTTP ${res.status}).`
            : `/sitemap.xml answered HTTP ${res.status}.`,
        evidence: { status: res.status },
        fixHint: "Publish /sitemap.xml. Shopify and Hydrogen generate one automatically.",
      };
    }
    const isXml = res.body.includes("<urlset") || res.body.includes("<sitemapindex");
    return {
      passed: isXml,
      score: isXml ? 100 : 40,
      detail: isXml ? "Valid sitemap found." : "File present but not valid XML sitemap.",
      evidence: { sizeBytes: res.body.length },
      fixHint: isXml
        ? undefined
        : "Serve an XML sitemap (<urlset> or <sitemapindex>) at /sitemap.xml, not an HTML page.",
    };
  },
};
