import type { CheckContext } from "../types.js";
import { blockOf, fetchText, type Block } from "./http.js";
import { extractJsonLd, flattenGraphs, hasType, offersOf, variantsOf } from "./jsonld.js";
import { samplePdp } from "./pdp.js";

export type VariantSource = "json-ld" | "product-form" | "page-data" | "products-js";

export type VariantLookup =
  | { kind: "found"; id: string; source: VariantSource }
  | { kind: "blocked"; block: Block }
  | { kind: "none" };

const VARIANT_PARAM_RE = /[?&]variant=(\d+)/;
const GID_RE = /gid:(?:\\?\/){2}shopify(?:\\?\/)ProductVariant(?:\\?\/)(\d+)/;
// Add-to-cart forms carry the selected variant: Hydrogen posts a
// merchandiseId GID, Liquid themes post a numeric `id`.
const FORM_RES = [
  /<input\b[^>]*\bname=["']merchandiseId["'][^>]*\bvalue=["']gid:\/\/shopify\/ProductVariant\/(\d+)["']/i,
  /<input\b[^>]*\bvalue=["']gid:\/\/shopify\/ProductVariant\/(\d+)["'][^>]*\bname=["']merchandiseId["']/i,
  /<input\b[^>]*\bname=["']id["'][^>]*\bvalue=["'](\d+)["']/i,
  /<input\b[^>]*\bvalue=["'](\d+)["'][^>]*\bname=["']id["']/i,
];

/** A variant ID from Product/ProductGroup JSON-LD offer URLs, preferring in-stock offers. */
export function variantFromJsonLd(html: string): string | null {
  const candidates: Array<{ id: string; inStock: boolean }> = [];
  for (const node of flattenGraphs(extractJsonLd(html))) {
    if (!hasType(node, "Product") && !hasType(node, "ProductGroup")) continue;
    for (const offer of offersOf(node)) {
      const m = String(offer?.url ?? "").match(VARIANT_PARAM_RE);
      if (m?.[1]) {
        candidates.push({ id: m[1], inStock: /InStock/i.test(String(offer?.availability ?? "")) });
      }
    }
    for (const item of [node, ...variantsOf(node)]) {
      const idMatch = String(item?.["@id"] ?? "").match(VARIANT_PARAM_RE);
      if (idMatch?.[1]) candidates.push({ id: idMatch[1], inStock: false });
    }
  }
  return (candidates.find((c) => c.inStock) ?? candidates[0])?.id ?? null;
}

export function variantFromProductForm(html: string): string | null {
  for (const re of FORM_RES) {
    const m = html.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

export function variantFromPageData(html: string): string | null {
  return html.match(GID_RE)?.[1] ?? null;
}

/**
 * Find a real variant ID for the sampled product page: JSON-LD offers, the
 * add-to-cart form, variant IDs in the page data, then Shopify's
 * /products/{handle}.js.
 */
export async function findVariant(
  ctx: Pick<CheckContext, "fetch">,
  pdp: { url: string; html: string },
): Promise<VariantLookup> {
  const fromHtml: Array<[VariantSource, string | null]> = [
    ["json-ld", variantFromJsonLd(pdp.html)],
    ["product-form", variantFromProductForm(pdp.html)],
    ["page-data", variantFromPageData(pdp.html)],
  ];
  for (const [source, id] of fromHtml) {
    if (id) return { kind: "found", id, source };
  }

  const handlePath = new URL(pdp.url).pathname.match(/^(.*\/products\/[^/]+?)\/?$/)?.[1];
  if (!handlePath) return { kind: "none" };
  const res = await fetchText(ctx, new URL(`${handlePath}.js`, pdp.url).toString());
  const block = blockOf(res);
  if (block) return { kind: "blocked", block };
  if (res.status !== 200) return { kind: "none" };
  try {
    const product = JSON.parse(res.body) as { variants?: Array<{ id?: unknown; available?: unknown }> };
    const variants = (product.variants ?? []).filter((v) => typeof v.id === "number" || typeof v.id === "string");
    const pick = variants.find((v) => v.available === true) ?? variants[0];
    return pick ? { kind: "found", id: String(pick.id), source: "products-js" } : { kind: "none" };
  } catch {
    return { kind: "none" };
  }
}

export type VariantSample =
  | { kind: "ok"; pdpUrl: string; id: string; source: VariantSource }
  | { kind: "blocked"; block: Block }
  | { kind: "none"; detail: string; pdpUrl?: string };

/** A real variant from the sampled product page, for permalink tests. */
export async function sampleVariant(ctx: Pick<CheckContext, "origin" | "fetch">): Promise<VariantSample> {
  const pdp = await samplePdp(ctx);
  if (pdp.kind === "blocked") return { kind: "blocked", block: pdp.block };
  if (pdp.kind === "missing") return { kind: "none", detail: `there was no product page to take a variant from (${pdp.detail})` };
  const variant = await findVariant(ctx, pdp);
  if (variant.kind === "blocked") return { kind: "blocked", block: variant.block };
  if (variant.kind === "none") {
    return { kind: "none", pdpUrl: pdp.url, detail: `no variant ID was found on ${pdp.url}` };
  }
  return { kind: "ok", pdpUrl: pdp.url, id: variant.id, source: variant.source };
}
