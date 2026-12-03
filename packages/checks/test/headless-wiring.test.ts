import { describe, expect, it } from "vitest";
import { headlessWiringCheck } from "../src/headless-wiring.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture, type RouteMap } from "./helpers/mock-fetch.js";

const LINK_HEADER = '</.well-known/ucp>; rel="ucp"; version="2026-08-25"';
const ucp = (name = "profile-shopify-2026-08-25.json") => ({
  body: fixture("ucp-profile", name),
  headers: { "content-type": "application/json" },
});
const page = (body: string, headers: Record<string, string>) => ({
  body,
  headers: { "content-type": "text/html", ...headers },
});
const redirect = (location: string) => ({ body: "", status: 303, headers: { location } });

// A sampled product with a real variant (30674260066384) via /products/{handle}.js.
const catalog: RouteMap = {
  "/sitemap.xml": fixture("cart-permalink", "sitemap.xml"),
  "/products/wool-runner": fixture("cart-permalink", "pdp-liquid-product-group.html"),
  "/products/wool-runner.js": fixture("cart-permalink", "products-wool-runner.js.json"),
};

describe("headless-wiring check", () => {
  it("passes a Shopify theme: profile, rel=ucp and the /buy permalink all work on the domain", async () => {
    const r = await runCheck(
      headlessWiringCheck,
      ctxFor({
        ...catalog,
        "/": page("<html><script>Shopify.theme = {}</script></html>", { "powered-by": "Shopify", link: LINK_HEADER }),
        "/.well-known/ucp": ucp(),
        "/buy/30674260066384:1": redirect("/cart/c/abc?key=k"),
      }),
    );
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({ stack: "liquid", profileOnDomain: true, permalink: { outcome: "handoff" } });
  });

  it("fails a headless Next.js brand domain without the UCP profile and says to proxy it", async () => {
    const r = await runCheck(
      headlessWiringCheck,
      ctxFor({
        ...catalog,
        "/": page('<html><script src="/_next/static/chunks/main.js"></script></html>', { "x-powered-by": "Next.js" }),
      }),
    );
    expect(r.passed).toBe(false);
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/No UCP profile on example\.com/);
    expect(r.detail).toMatch(/Detected Next\.js/);
    expect(r.fixHint).toMatch(/Proxy \/\.well-known\/ucp and \/buy\/\* from this domain to your Shopify store/);
  });

  it("tells a Hydrogen storefront on Oxygen without rel=ucp to upgrade Hydrogen", async () => {
    const r = await runCheck(
      headlessWiringCheck,
      ctxFor({
        ...catalog,
        "/": page("<html></html>", { "powered-by": "Shopify, Oxygen, Hydrogen" }),
        "/.well-known/ucp": ucp("profile-hydrogen.json"),
        "https://checkout.example.com/buy/30674260066384:1": redirect("https://checkout.example.com/cart/c/tok"),
      }),
    );
    expect(r.score).toBe(80);
    expect(r.passed).toBe(true);
    expect(r.fixHint).toMatch(/Hydrogen 2026\.10\.4/);
  });

  it("fails when the profile's /buy permalink lands on a password page", async () => {
    const r = await runCheck(
      headlessWiringCheck,
      ctxFor({
        ...catalog,
        "/": page("<html></html>", { "x-powered-by": "Next.js" }),
        "/.well-known/ucp": ucp("profile-hydrogen.json"),
        "https://checkout.example.com/buy/30674260066384:1": redirect("https://checkout.example.com/password"),
      }),
    );
    expect(r.score).toBe(50);
    expect(r.passed).toBe(false);
    expect(r.fixHint).toMatch(/password page/);
  });

  it("fails the permalink part when the store behind /buy is password-protected, even with no variant to test", async () => {
    const r = await runCheck(
      headlessWiringCheck,
      ctxFor({
        "/": page("<html></html>", { "x-powered-by": "Next.js" }),
        "/.well-known/ucp": ucp("profile-hydrogen.json"),
        "https://checkout.example.com/": redirect("https://checkout.example.com/password"),
        "https://checkout.example.com/password": page("<html>Opening soon</html>", {}),
      }),
    );
    expect(r.score).toBe(50);
    expect(r.detail).toMatch(/checkout\.example\.com\) shows a password page/);
    expect(r.fixHint).toMatch(/Remove the storefront password/);
  });

  it.each([
    ["was rate-limited", { body: "", status: 429, headers: { "retry-after": "600" } }],
    ["answered with a server error", { body: "Internal error", status: 500 }],
  ])("doesn't detect a stack or judge rel=ucp when the homepage %s", async (_, home) => {
    const r = await runCheck(headlessWiringCheck, ctxFor({ ...catalog, "/": home }));
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/The homepage didn't load, so the storefront type wasn't detected\.$/);
    expect(r.detail).not.toMatch(/Detected |rel="ucp"/);
    expect(r.evidence).toMatchObject({ stack: null, relUcp: null });
    expect(r.fixHint).toMatch(/^Serve \/\.well-known\/ucp on this domain\./);
  });

  it("tests /buy instead of assuming a password when the Shopify store's homepage is rate-limited", async () => {
    const r = await runCheck(
      headlessWiringCheck,
      ctxFor({
        ...catalog,
        "/": page("<html></html>", { "x-powered-by": "Next.js", link: LINK_HEADER }),
        "/.well-known/ucp": ucp("profile-hydrogen.json"),
        "https://checkout.example.com/": { body: "", status: 429, headers: { "retry-after": "600" } },
        "https://checkout.example.com/buy/30674260066384:1": redirect("https://checkout.example.com/cart/c/tok"),
      }),
    );
    expect(r.score).toBe(100);
    expect(r.detail).not.toMatch(/password/);
  });

  it("says the /buy permalink couldn't be checked when the product page was rate-limited", async () => {
    const r = await runCheck(
      headlessWiringCheck,
      ctxFor({
        "/": page("<html><script>Shopify.theme = {}</script></html>", { "powered-by": "Shopify", link: LINK_HEADER }),
        "/.well-known/ucp": ucp(),
        "/sitemap.xml": { body: "", status: 429, headers: { "retry-after": "600" } },
      }),
    );
    expect(r.score).toBe(100);
    expect(r.detail).toMatch(/the \/buy permalink couldn't be checked/);
    expect(r.detail).not.toMatch(/no product variant/);
  });

  it("is unscored when the profile request is rate-limited", async () => {
    const r = await runCheck(headlessWiringCheck, ctxFor({ "/.well-known/ucp": { body: "", status: 429 } }));
    expect(r.unscored).toBe("rate-limited");
  });
});
