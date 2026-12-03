import type { Check } from "./types.js";
import { samplePdp } from "./util/pdp.js";
import { blockedResult } from "./util/http.js";
import { extractJsonLd, findProduct, offersOf, variantsOf } from "./util/jsonld.js";

const IDENTIFIER_KEYS = ["gtin", "gtin8", "gtin12", "gtin13", "gtin14", "mpn", "sku"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hasValue(node: any, key: string): boolean {
  const v = node?.[key];
  return (typeof v === "string" && v.length > 0) || typeof v === "number" || (v != null && typeof v === "object");
}

// A Product or ProductGroup node 45, +10 per required field (name, image,
// description, offers), then +5 each for brand, a product identifier
// (GTIN, MPN or SKU), and return or shipping policy markup.
const NODE_POINTS = 45;
const FIELD_POINTS = 10;
const BONUS_POINTS = 5;

export const productJsonLdCheck: Check = {
  id: "product-jsonld",
  name: "schema.org Product JSON-LD on PDP",
  category: "product-data",
  severity: "critical",
  async run(ctx) {
    const pdp = await samplePdp(ctx);
    if (pdp.kind === "blocked") return blockedResult(pdp.block);
    if (pdp.kind === "missing") {
      return {
        passed: false,
        score: 0,
        detail: `Couldn't sample a product page: ${pdp.detail}.`,
        fixHint:
          "Publish a sitemap that lists your product URLs. Shopify and Hydrogen generate one automatically at /sitemap.xml.",
      };
    }

    const blocks = extractJsonLd(pdp.html);
    if (blocks.length === 0) {
      return {
        passed: false,
        score: 0,
        detail: `No JSON-LD blocks on ${pdp.url}.`,
        evidence: { sampledPdp: pdp.url, jsonLdBlocks: 0 },
        fixHint:
          "Add a <script type=\"application/ld+json\"> Product block to your product template. Agents need it to read pricing and availability.",
      };
    }

    const product = findProduct(pdp.html);
    if (!product) {
      return {
        passed: false,
        score: 25,
        detail: `JSON-LD present on ${pdp.url} but no Product or ProductGroup node found.`,
        evidence: { sampledPdp: pdp.url, jsonLdBlocks: blocks.length },
        fixHint:
          "Your JSON-LD doesn't include a Product node. Add one with name, image, description, and offers fields.",
      };
    }

    const variants = variantsOf(product);
    const offers = offersOf(product);
    const nodes = [product, ...variants];
    const fields = {
      name: typeof product.name === "string" && product.name.length > 0,
      image: Boolean(product.image),
      description: typeof product.description === "string" && product.description.length > 0,
      offers: offers.length > 0,
    };
    const bonus = {
      brand: hasValue(product, "brand"),
      identifier: nodes.some((n) => IDENTIFIER_KEYS.some((k) => hasValue(n, k))),
      policies: [...nodes, ...offers].some(
        (n) => hasValue(n, "hasMerchantReturnPolicy") || hasValue(n, "shippingDetails"),
      ),
    };
    const fieldCount = Object.values(fields).filter(Boolean).length;
    const bonusCount = Object.values(bonus).filter(Boolean).length;
    const score = Math.min(100, NODE_POINTS + fieldCount * FIELD_POINTS + bonusCount * BONUS_POINTS);

    const missingFields = Object.entries(fields).filter(([, ok]) => !ok).map(([k]) => k);
    const missingBonus = [
      ...(bonus.brand ? [] : ["brand"]),
      ...(bonus.identifier ? [] : ["a GTIN, MPN or SKU"]),
      ...(bonus.policies ? [] : ["return or shipping policy markup (hasMerchantReturnPolicy, shippingDetails)"]),
    ];
    const type = Array.isArray(product["@type"]) ? product["@type"].join("/") : product["@type"];

    return {
      passed: score >= 60,
      score,
      detail: `${type} JSON-LD found on ${pdp.url}. Required fields: ${fieldCount}/4 (name, image, description, offers${variants.length > 0 ? ", read through hasVariant" : ""}). Extras: ${bonusCount}/3 (brand, product identifier, return or shipping markup).`,
      evidence: {
        sampledPdp: pdp.url,
        jsonLdBlocks: blocks.length,
        type,
        variants: variants.length,
        fields,
        extras: bonus,
      },
      fixHint:
        missingFields.length > 0
          ? `Add the missing fields to your Product JSON-LD: ${missingFields.join(", ")}.`
          : missingBonus.length > 0
            ? `Optional: add ${missingBonus.join(", ")} to help agents match and compare your products.`
            : undefined,
    };
  },
};
