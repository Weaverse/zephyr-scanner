import { describe, expect, it } from "vitest";
import { variantFromJsonLd, variantFromPageData } from "../src/util/variant.js";

const jsonLd = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe("variant lookup", () => {
  it("reads ?variant= from ProductGroup.hasVariant offers and prefers an in-stock one", () => {
    const html = jsonLd({
      "@type": "ProductGroup",
      hasVariant: [
        {
          "@type": "Product",
          offers: { url: "https://example.com/products/tee?variant=111", availability: "https://schema.org/OutOfStock" },
        },
        {
          "@type": "Product",
          offers: { url: "https://example.com/products/tee?variant=222", availability: "https://schema.org/InStock" },
        },
      ],
    });
    expect(variantFromJsonLd(html)).toBe("222");
  });

  it("finds variant GIDs in serialized page data, including JSON-escaped slashes", () => {
    expect(variantFromPageData(`{"id":"gid:\\/\\/shopify\\/ProductVariant\\/987"}`)).toBe("987");
    expect(variantFromPageData(`"gid://shopify/ProductVariant/654"`)).toBe("654");
  });
});
