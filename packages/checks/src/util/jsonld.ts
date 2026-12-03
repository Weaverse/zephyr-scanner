const JSONLD_RE =
  /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

export interface JsonLdBlock {
  raw: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

export function extractJsonLd(html: string): JsonLdBlock[] {
  const blocks: JsonLdBlock[] = [];
  for (const m of html.matchAll(JSONLD_RE)) {
    const raw = (m[1] ?? "").trim();
    if (!raw) continue;
    try {
      blocks.push({ raw, data: JSON.parse(raw) });
    } catch {
      // skip malformed blocks; we still record the raw for evidence
      blocks.push({ raw, data: null });
    }
  }
  return blocks;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function flattenGraphs(blocks: JsonLdBlock[]): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = [];
  for (const b of blocks) {
    if (!b.data) continue;
    if (Array.isArray(b.data)) out.push(...b.data);
    else if (b.data["@graph"] && Array.isArray(b.data["@graph"]))
      out.push(...b.data["@graph"]);
    else out.push(b.data);
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function hasType(node: any, type: string): boolean {
  if (!node || typeof node !== "object") return false;
  const t = node["@type"];
  if (Array.isArray(t)) return t.includes(type);
  return t === type;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function findProduct(html: string): any | null {
  const flat = flattenGraphs(extractJsonLd(html));
  // schema.org has both Product (single SKU) and ProductGroup (a variant family
  // — Shopify uses this when a product has multiple variants).
  return (
    flat.find((n) => hasType(n, "Product") || hasType(n, "ProductGroup")) ??
    null
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function asArray(value: any): any[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Variant Products of a ProductGroup (schema.org `hasVariant`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function variantsOf(product: any): any[] {
  return asArray(product?.hasVariant).filter((v) => v && typeof v === "object");
}

/**
 * Every Offer for a product: its own `offers` (single, array or
 * AggregateOffer.offers) plus those of each `hasVariant` Product, which is
 * where Google's variant markup and Shopify's structured_data put them.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function offersOf(product: any): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const own = (node: any) =>
    asArray(node?.offers).flatMap((o) => (o?.["@type"] === "AggregateOffer" && o.offers ? asArray(o.offers) : [o]));
  return [...own(product), ...variantsOf(product).flatMap(own)].filter((o) => o && typeof o === "object");
}
