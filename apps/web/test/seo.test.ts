import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { getContainerRenderer } from "@astrojs/react";
import { loadRenderers } from "astro:container";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { API_BASE } from "../src/lib/api";
import NotFound from "../src/pages/404.astro";
import About from "../src/pages/about.astro";
import CompareCloudflare from "../src/pages/compare/cloudflare-agent-readiness.astro";
import CompareIndex from "../src/pages/compare/index.astro";
import CompareShopify from "../src/pages/compare/shopify-commerce-readiness.astro";
import Hydrogen from "../src/pages/hydrogen.astro";
import Home from "../src/pages/index.astro";
import Leaderboard from "../src/pages/leaderboard.astro";
import Methodology from "../src/pages/methodology.astro";
import Result from "../src/pages/scan/[domain].astro";

// JSON bodies are read loosely in these tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const SITE = "https://isyourstoreagentready.com";

const storedScan = {
  id: "stored1",
  target: "https://allbirds.com/",
  scannedAt: "2026-12-03T10:03:52.083Z",
  meta: { apiVersion: "0.3.0", methodology: "v2", checksCovered: 1, checksTotal: 1, limitedCoverage: false, cached: true, durationMs: 900 },
  score: { overall: 95, grade: "A", passed: 1, total: 1, unscored: 0, incomplete: false, categories: [{ category: "discoverability", score: 95, passed: 1, total: 1 }] },
  results: [{ id: "sitemap", name: "sitemap.xml", category: "discoverability", severity: "important", passed: true, score: 100, detail: "Lists 12 URLs.", durationMs: 10 }],
};
const board = { period: "30d", category: null, entries: [{ rank: 1, domain: "allbirds.com", score: 95, grade: "A", scannedAt: storedScan.scannedAt }] };

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create({ renderers: await loadRenderers([getContainerRenderer()]) });
  container.addClientRenderer({ name: "@astrojs/react", entrypoint: "@astrojs/react/client.js" });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

interface Page {
  path: string;
  component: Parameters<AstroContainer["renderToString"]>[0];
  params?: Record<string, string>;
  breadcrumb?: string[];
  types: string[];
}

const PAGES: Page[] = [
  { path: "/", component: Home, types: ["Organization", "WebSite", "WebApplication"] },
  { path: "/about", component: About, breadcrumb: ["Home", "About"], types: ["BreadcrumbList"] },
  { path: "/hydrogen", component: Hydrogen, breadcrumb: ["Home", "Hydrogen"], types: ["BreadcrumbList"] },
  { path: "/leaderboard", component: Leaderboard, breadcrumb: ["Home", "Leaderboard"], types: ["BreadcrumbList"] },
  { path: "/methodology", component: Methodology, breadcrumb: ["Home", "Methodology"], types: ["BreadcrumbList"] },
  { path: "/compare", component: CompareIndex, breadcrumb: ["Home", "Compare"], types: ["BreadcrumbList"] },
  { path: "/compare/shopify-commerce-readiness", component: CompareShopify, breadcrumb: ["Home", "Compare", "Shopify Commerce Readiness"], types: ["BreadcrumbList"] },
  { path: "/compare/cloudflare-agent-readiness", component: CompareCloudflare, breadcrumb: ["Home", "Compare", "Cloudflare Agent Readiness"], types: ["BreadcrumbList"] },
  { path: "/scan/allbirds.com", component: Result, params: { domain: "allbirds.com" }, breadcrumb: ["Home", "allbirds.com"], types: ["WebPage", "BreadcrumbList"] },
];

async function render(page: Pick<Page, "path" | "component" | "params">): Promise<string> {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes("/leaderboard") ? board : storedScan), { status: 200 })),
  );
  return container.renderToString(page.component, { params: page.params, request: new Request(`${SITE}${page.path}`) });
}

const decode = (s: string) => s.replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const title = (html: string) => decode(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "");
const meta = (html: string, attr: string) => decode(new RegExp(`<meta (?:name|property)="${attr}" content="([^"]*)"`).exec(html)?.[1] ?? "");
const jsonLd = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1] as string) as Json);
const nodes = (blocks: Array<Json>) => blocks.flatMap((b) => (b["@graph"] as Array<Json> | undefined) ?? [b]);

describe("page titles, descriptions and share images", () => {
  it("every page has a title of 60 characters or fewer, a description of 160 or fewer and a share image", async () => {
    for (const page of PAGES) await expectSeo(page);
  });

  async function expectSeo(page: Page) {
    const html = await render(page);
    expect(title(html).length, page.path).toBeGreaterThan(0);
    expect(title(html).length, page.path).toBeLessThanOrEqual(60);
    expect(meta(html, "description").length, page.path).toBeGreaterThan(0);
    expect(meta(html, "description").length, page.path).toBeLessThanOrEqual(160);
    // The site's image, or the store's from the API (API_BASE: the API origin in production).
    expect(meta(html, "og:image")).toBe(page.params ? `${API_BASE}/og/${page.params.domain}.png?v=shoreline-1` : page.path === "/leaderboard" ? "https://api.isyourstoreagentready.com/leaderboard/og.png?v=shoreline-1" : `${SITE}/og.png`);
    expect(meta(html, "twitter:image")).toBe(meta(html, "og:image"));
  }

  it("gives every indexable page its own description", async () => {
    const descriptions = await Promise.all(PAGES.map(async (p) => meta(await render(p), "description")));
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  it("keeps long store domains within the title and description limits", async () => {
    const domain = `${"a".repeat(60)}.example-store.com`;
    const html = await render({ path: `/scan/${domain}`, component: Result, params: { domain } });
    expect(title(html).length).toBeLessThanOrEqual(60);
    expect(meta(html, "description").length).toBeLessThanOrEqual(160);
  });

  it("the 404 page has a title, the default description and a share image", async () => {
    const html = await render({ path: "/missing", component: NotFound });
    expect(title(html)).toBe("Page not found | Agent Ready");
    expect(meta(html, "og:image")).toBe(`${SITE}/og.png`);
  });
});

describe("structured data", () => {
  it.each(PAGES.map((p) => [p.path, p] as const))("%s has valid schema.org JSON-LD of the expected types", async (_, page) => {
    const blocks = jsonLd(await render(page));
    for (const block of blocks) expect(block["@context"]).toBe("https://schema.org");
    const all = nodes(blocks);
    expect(all.map((n) => n["@type"]).sort()).toEqual([...page.types].sort());
    expect(JSON.stringify(blocks)).not.toMatch(/"@type":"(Review|Rating|AggregateRating)"/);
    if (page.breadcrumb) {
      const list = all.find((n) => n["@type"] === "BreadcrumbList")!;
      expect(list.itemListElement.map((i: Record<string, unknown>) => i.name)).toEqual(page.breadcrumb);
      list.itemListElement.forEach((item: Record<string, unknown>, i: number) => {
        expect(item).toMatchObject({ "@type": "ListItem", position: i + 1 });
        expect(String(item.item)).toMatch(new RegExp(`^${SITE}/`));
      });
      expect(list.itemListElement.at(-1).item).toBe(`${SITE}${page.path}`);
    }
  });

  it("describes the home page's publisher, website and free web app", async () => {
    const all = nodes(jsonLd(await render(PAGES[0]!)));
    expect(all.find((n) => n["@type"] === "WebApplication")).toMatchObject({
      name: "Agent Ready",
      url: `${SITE}/`,
      applicationCategory: "BusinessApplication",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": "https://weaverse.io/#organization" },
    });
    expect(all.find((n) => n["@type"] === "Organization")).toMatchObject({ name: "Weaverse", url: "https://weaverse.io" });
  });

  it("marks a result page as a page about the store, dated by its latest scan, and an unscanned store's page not at all", async () => {
    const all = nodes(jsonLd(await render(PAGES.at(-1)!)));
    expect(all.find((n) => n["@type"] === "WebPage")).toMatchObject({
      url: `${SITE}/scan/allbirds.com`,
      dateModified: storedScan.scannedAt,
      about: { "@type": "WebSite", name: "allbirds.com", url: "https://allbirds.com/" },
    });
    // The page for a store without a scan is noindex: no markup for it.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "no scan for domain" }), { status: 404 })));
    const html = await container.renderToString(Result, { params: { domain: "newstore.com" }, request: new Request(`${SITE}/scan/newstore.com`) });
    expect(jsonLd(html)).toEqual([]);
  });
});
