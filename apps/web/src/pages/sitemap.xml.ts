import type { APIRoute } from "astro";
import { fetchLeaderboard } from "../lib/api";

// Rendered on request so it lists every store on the leaderboard (the API's
// limit of 100 covers all of them) with the date of its latest scan.
export const prerender = false;

const SITE = "https://isyourstoreagentready.com";

const PAGES = [
  "/",
  "/hydrogen",
  "/compare",
  "/compare/shopify-commerce-readiness",
  "/compare/cloudflare-agent-readiness",
  "/leaderboard",
  "/methodology",
  "/about",
];

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function urlEntry(loc: string, lastmod?: string): string {
  return `  <url><loc>${xmlEscape(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`;
}

/** Leaderboard stores with a valid domain and scan date. If the API is down, the static pages still go out. */
async function storePages(): Promise<string[]> {
  const board = await fetchLeaderboard({ period: "all", limit: 100 });
  if (!("entries" in board)) return [];
  return board.entries.flatMap((entry) => {
    const scannedAt = new Date(entry.scannedAt);
    if (!/^[a-z0-9.-]{1,253}$/.test(entry.domain) || Number.isNaN(scannedAt.getTime())) return [];
    return [urlEntry(`${SITE}/scan/${entry.domain}`, scannedAt.toISOString())];
  });
}

export const GET: APIRoute = async () => {
  const urls = [...PAGES.map((p) => urlEntry(`${SITE}${p}`)), ...(await storePages())];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`;
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
