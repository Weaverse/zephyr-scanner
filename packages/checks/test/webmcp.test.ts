import { describe, expect, it } from "vitest";
import { webmcpCheck } from "../src/webmcp.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture } from "./helpers/mock-fetch.js";

const home = (name: string, headers: Record<string, string> = {}) =>
  ctxFor({ "/": { body: fixture("webmcp", name), headers: { "content-type": "text/html", ...headers } } });

describe("webmcp check", () => {
  it("detects Shopify's WebMCP adapter on a Liquid storefront", async () => {
    const r = await runCheck(webmcpCheck, home("home-shopify-adapter.html", { "powered-by": "Shopify" }));
    expect(r.passed).toBe(true);
    expect(r.evidence).toMatchObject({ shopifyAdapter: true });
  });

  it("detects imperative registration with modelContext.registerTool()", async () => {
    const r = await runCheck(webmcpCheck, home("home-register-tool.html"));
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({ imperative: true });
  });

  it("detects declarative tool forms", async () => {
    const r = await runCheck(webmcpCheck, home("home-declarative.html"));
    expect(r.passed).toBe(true);
    expect(r.evidence).toMatchObject({ declarative: true });
  });

  it("ignores the WebMCP-Available header and webmcp meta tag the scanner used to invent", async () => {
    const r = await runCheck(
      webmcpCheck,
      ctxFor({
        "/": {
          body: '<html><head><meta name="webmcp" content="enabled"></head></html>',
          headers: { "content-type": "text/html", "webmcp-available": "true" },
        },
      }),
    );
    expect(r.passed).toBe(false);
    expect(r.score).toBe(0);
    expect(r.fixHint).toMatch(/registerTool/);
  });

  it("leaves a Hydrogen storefront with ShopifyScripts unscored, since its tools load at runtime", async () => {
    const r = await runCheck(webmcpCheck, home("home-hydrogen.html", { "powered-by": "Shopify, Oxygen, Hydrogen" }));
    expect(r.unscored).toBe("runtime-only");
  });

  it("fails a page with no tools", async () => {
    const r = await runCheck(webmcpCheck, home("home-none.html"));
    expect(r.passed).toBe(false);
  });
});
