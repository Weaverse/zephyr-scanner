import { describe, expect, it } from "vitest";
import { allChecks, runAll } from "../src/index.js";
import { ctxFor, fixture } from "./helpers/mock-fetch.js";

describe("runAll", () => {
  it("requests each URL once per scan, sharing responses between checks", async () => {
    const calls: string[] = [];
    const results = await runAll(
      ctxFor(
        {
          "/": "<html><head><title>Store</title></head><body></body></html>",
          "/robots.txt": fixture("robots-txt", "shopify-default.txt"),
          "/sitemap.xml": fixture("cart-permalink", "sitemap.xml"),
          "/products/wool-runner": fixture("cart-permalink", "pdp-hydrogen.html"),
          "/cart/50283605098803:1": { body: "", status: 302, headers: { location: "/checkouts/cn/x" } },
        },
        "https://example.com",
        calls,
      ),
    );
    expect(results).toHaveLength(allChecks.length);
    const repeated = calls.filter((c, i) => calls.indexOf(c) !== i);
    expect(repeated).toEqual([]);
    expect(calls.filter((c) => c === "https://example.com/products/wool-runner")).toHaveLength(1);
  });

  it("never reports 'not found' for a store that rate-limits every request", async () => {
    const results = await runAll(
      { url: "https://example.com/", origin: "https://example.com", fetch: (async () => new Response("", { status: 429 })) as typeof fetch },
      { sleep: async () => undefined },
    );
    for (const r of results) {
      expect(r.unscored, r.id).toBe("rate-limited");
      expect(r.detail, r.id).not.toMatch(/not found/i);
    }
  });
});
