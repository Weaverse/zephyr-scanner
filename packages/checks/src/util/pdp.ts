import type { CheckContext } from "../types.js";
import { blockOf, fetchText, type Block } from "./http.js";

const SITEMAP_INDEX_RE = /<sitemapindex/i;
const LOC_RE = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
const PRODUCT_PATH_RE = /\/products?\/[^/?#]+/i;
const GIFT_CARD_RE = /\/products?\/[^/?#]*gift-?card/i;

const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};

function locsFrom(xml: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(LOC_RE)) {
    if (m[1]) out.push(m[1].replace(/&(?:amp|lt|gt|quot|apos);/g, (e) => XML_ENTITIES[e] ?? e));
  }
  return out;
}

/** First product URL, skipping gift cards (they carry no regular offers). */
function pickProductUrl(urls: string[]): string | null {
  const products = urls.filter((u) => PRODUCT_PATH_RE.test(u));
  return products.find((u) => !GIFT_CARD_RE.test(u)) ?? products[0] ?? null;
}

export type PdpSample =
  | { kind: "ok"; url: string; html: string }
  | { kind: "blocked"; block: Block }
  | { kind: "missing"; detail: string };

/**
 * Pick one product page from /sitemap.xml (following a sitemap index to its
 * product sitemap) and fetch it. Fetches go through `ctx.fetch`, which
 * `runAll` shares between checks, so every product check sees the same page.
 */
export async function samplePdp(ctx: Pick<CheckContext, "origin" | "fetch">): Promise<PdpSample> {
  const sitemapUrl = new URL("/sitemap.xml", ctx.origin).toString();
  const sitemap = await fetchText(ctx, sitemapUrl);
  const sitemapBlock = blockOf(sitemap);
  if (sitemapBlock) return { kind: "blocked", block: sitemapBlock };
  if (sitemap.status !== 200) {
    return { kind: "missing", detail: `/sitemap.xml answered HTTP ${sitemap.status}` };
  }

  let xml = sitemap.body;
  if (SITEMAP_INDEX_RE.test(xml)) {
    const children = locsFrom(xml);
    const child = children.find((u) => /product/i.test(u)) ?? children[0];
    if (!child) return { kind: "missing", detail: "the sitemap index lists no sitemaps" };
    const childRes = await fetchText(ctx, child);
    const childBlock = blockOf(childRes);
    if (childBlock) return { kind: "blocked", block: childBlock };
    if (childRes.status !== 200) {
      return { kind: "missing", detail: `${child} answered HTTP ${childRes.status}` };
    }
    xml = childRes.body;
  }

  const url = pickProductUrl(locsFrom(xml));
  if (!url) return { kind: "missing", detail: "the sitemap lists no product URLs" };

  const pdp = await fetchText(ctx, url);
  const pdpBlock = blockOf(pdp);
  if (pdpBlock) return { kind: "blocked", block: pdpBlock };
  if (pdp.status !== 200) {
    return { kind: "missing", detail: `the sampled product page ${url} answered HTTP ${pdp.status}` };
  }
  return { kind: "ok", url, html: pdp.body };
}
