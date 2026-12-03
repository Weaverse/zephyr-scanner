import { describe, expect, it } from "vitest";
import { productJsonLdCheck } from "../src/product-jsonld.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture } from "./helpers/mock-fetch.js";

const sitemap = () => fixture("product-jsonld", "sitemap.xml");
const sitemapIndex = () => fixture("product-jsonld", "sitemap-index.xml");

describe("product-jsonld check", () => {
  it("scores 90 for the four required fields plus a SKU", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml": sitemap(),
        "/products/blue-shirt": fixture("product-jsonld", "pdp-pass.html"),
      }),
    );
    expect(r.passed).toBe(true);
    expect(r.score).toBe(90);
    expect(r.evidence).toMatchObject({
      sampledPdp: "https://example.com/products/blue-shirt",
      extras: { brand: false, identifier: true, policies: false },
    });
    expect(r.fixHint).toMatch(/^Optional: add brand/);
  });

  it("scores partial when Product node is present but fields are missing", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml": sitemap(),
        "/products/blue-shirt": fixture("product-jsonld", "pdp-partial.html"),
      }),
    );
    expect(r.score).toBeGreaterThanOrEqual(60);
    expect(r.score).toBeLessThan(100);
  });

  it("scores 25 when JSON-LD exists but no Product node", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml": sitemap(),
        "/products/blue-shirt": fixture("product-jsonld", "pdp-no-product.html"),
      }),
    );
    expect(r.score).toBe(25);
    expect(r.passed).toBe(false);
  });

  it("scores 0 when no JSON-LD on the PDP", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml": sitemap(),
        "/products/blue-shirt": fixture("product-jsonld", "pdp-no-jsonld.html"),
      }),
    );
    expect(r.score).toBe(0);
  });

  it("scores 0 when no sitemap is published", async () => {
    const r = await runCheck(productJsonLdCheck, ctxFor({}));
    expect(r.score).toBe(0);
  });

  it("does not judge a non-product page when the sitemap lists no product URLs", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml":
          '<urlset><url><loc>https://example.com/pages/contact</loc></url></urlset>',
        "/pages/contact": fixture("product-jsonld", "pdp-no-product.html"),
      }),
    );
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/no product URLs/);
  });

  it("recognises Schema.org ProductGroup (used by Shopify for variant families)", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml": sitemap(),
        "/products/blue-shirt": fixture("product-jsonld", "pdp-product-group.html"),
      }),
    );
    expect(r.score).toBe(85);
    expect(r.passed).toBe(true);
  });

  it("reads offers through hasVariant and rewards brand, identifiers and policy markup", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml": sitemap(),
        "/products/blue-shirt": fixture("product-jsonld", "pdp-product-group-variants.html"),
      }),
    );
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({
      type: "ProductGroup",
      variants: 2,
      fields: { offers: true },
      extras: { brand: true, identifier: true, policies: true },
    });
  });

  it("follows a sitemap index to find product URLs", async () => {
    const r = await runCheck(
      productJsonLdCheck,
      ctxFor({
        "/sitemap.xml": sitemapIndex(),
        "https://example.com/sitemap_products_1.xml": sitemap(),
        "/products/blue-shirt": fixture("product-jsonld", "pdp-pass.html"),
      }),
    );
    expect(r.passed).toBe(true);
  });
});
