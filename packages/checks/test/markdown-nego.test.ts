import { describe, expect, it } from "vitest";
import { markdownNegoCheck } from "../src/markdown-nego.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture } from "./helpers/mock-fetch.js";

const md = (body: string) => ({ body, headers: { "content-type": "text/markdown; charset=utf-8" } });
const store = {
  "/sitemap.xml": fixture("product-jsonld", "sitemap.xml"),
  "/products/blue-shirt": fixture("product-jsonld", "pdp-pass.html"),
};

describe("markdown-nego check", () => {
  it("passes when the homepage and the product page both answer in Markdown", async () => {
    const r = await runCheck(
      markdownNegoCheck,
      ctxFor({
        ...store,
        "/ [text/markdown]": md("# Store"),
        "/products/blue-shirt [text/markdown]": md("# Blue Shirt\n\n$29"),
      }),
    );
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({ sampledPdp: "https://example.com/products/blue-shirt" });
  });

  it("doesn't trust a text/markdown header on an HTML body", async () => {
    const r = await runCheck(
      markdownNegoCheck,
      ctxFor({ "/ [text/markdown]": md("<!--\nBRAND\n-->\n<!doctype html><html></html>") }),
    );
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/said text\/markdown but sent an HTML page/);
  });

  it("flags a product page that 404s when asked for Markdown", async () => {
    const r = await runCheck(
      markdownNegoCheck,
      ctxFor({
        ...store,
        "/ [text/markdown]": md("# Store"),
        "/products/blue-shirt [text/markdown]": { body: "Not found", status: 404 },
      }),
    );
    expect(r.score).toBe(50);
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/404 when asked for Markdown, though it loads as HTML/);
  });

  it("is unscored when the homepage returns Markdown but the product page is rate-limited", async () => {
    const r = await runCheck(
      markdownNegoCheck,
      ctxFor({
        ...store,
        "/ [text/markdown]": md("# Store"),
        "/products/blue-shirt [text/markdown]": { body: "", status: 429, headers: { "retry-after": "600" } },
      }),
    );
    expect(r.unscored).toBe("rate-limited");
  });

  it("still fails on the homepage when the product page is rate-limited", async () => {
    const r = await runCheck(
      markdownNegoCheck,
      ctxFor({
        ...store,
        "/ [text/markdown]": { body: "<!doctype html><html></html>", headers: { "content-type": "text/html" } },
        "/products/blue-shirt [text/markdown]": { body: "", status: 429, headers: { "retry-after": "600" } },
      }),
    );
    expect(r.unscored).toBeUndefined();
    expect(r.score).toBe(0);
  });

  it("scores 0 when the server returns HTML", async () => {
    const r = await runCheck(
      markdownNegoCheck,
      ctxFor({ "/": { body: "<html></html>", headers: { "content-type": "text/html" } } }),
    );
    expect(r.score).toBe(0);
    expect(r.fixHint).toMatch(/Accept: text\/markdown/);
  });
});
