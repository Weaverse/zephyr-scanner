import { describe, expect, it } from "vitest";
import { catalogEligibilityCheck } from "../src/catalog-eligibility.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture, type RouteMap } from "./helpers/mock-fetch.js";

const page = (name: string) => ({
  body: fixture("catalog-eligibility", name),
  headers: { "content-type": "text/html; charset=utf-8" },
});

// Live captures, anonymized: a Shopify theme's policy page, a Hydrogen theme
// that titles policy pages with the shop name only, and a Hydrogen storefront
// that redirects to a locale path first.
const policies: RouteMap = {
  "/policies/terms-of-service": page("policy-shopify-theme.html"),
  "/policies/privacy-policy": page("policy-hydrogen-theme.html"),
  "/policies/refund-policy": { body: "", status: 302, headers: { location: "/en-us/policies/refund-policy" } },
  "/en-us/policies/refund-policy": page("policy-hydrogen.html"),
};

describe("catalog-eligibility check", () => {
  it("passes when all three policy pages are published and there is no password", async () => {
    const r = await runCheck(catalogEligibilityCheck, ctxFor({ "/": page("home-shopify-theme.html"), ...policies }));
    expect(r.passed).toBe(true);
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({
      policies: [
        { handle: "terms-of-service", foundAt: "https://example.com/policies/terms-of-service" },
        { handle: "privacy-policy", foundAt: "https://example.com/policies/privacy-policy" },
        { handle: "refund-policy", foundAt: "https://example.com/en-us/policies/refund-policy" },
      ],
    });
  });

  it("doesn't count policy URLs that redirect to the homepage, and looks on the Shopify store behind a headless profile", async () => {
    const toHome = { body: "", status: 302, headers: { location: "/" } };
    const brand: RouteMap = {
      "/": page("home-shopify-theme.html"),
      "/policies/terms-of-service": toHome,
      "/policies/privacy-policy": toHome,
      "/policies/refund-policy": toHome,
    };
    const alone = await runCheck(catalogEligibilityCheck, ctxFor(brand));
    expect(alone.score).toBe(0);
    expect(alone.detail).toMatch(/Missing: terms of service, privacy policy, refund policy/);

    const calls: string[] = [];
    const headless = await runCheck(
      catalogEligibilityCheck,
      ctxFor(
        {
          ...brand,
          "/.well-known/ucp": {
            body: fixture("ucp-profile", "profile-hydrogen.json"),
            headers: { "content-type": "application/json" },
          },
          "https://checkout.example.com/": page("home-shopify-theme.html"),
          "https://checkout.example.com/policies/terms-of-service": page("policy-shopify-theme.html"),
          "https://checkout.example.com/policies/privacy-policy": page("policy-hydrogen-theme.html"),
          "https://checkout.example.com/policies/refund-policy": page("policy-hydrogen.html"),
        },
        "https://example.com",
        calls,
      ),
    );
    expect(calls).toContain("https://checkout.example.com/policies/refund-policy");
    expect(headless.score).toBe(100);
    expect(headless.evidence).toMatchObject({
      policies: [
        {
          handle: "terms-of-service",
          foundAt: "https://checkout.example.com/policies/terms-of-service",
          checked: [
            { url: "https://example.com/policies/terms-of-service", answer: "redirected", finalUrl: "https://example.com/" },
            { url: "https://checkout.example.com/policies/terms-of-service", answer: "found" },
          ],
        },
        { handle: "privacy-policy", foundAt: "https://checkout.example.com/policies/privacy-policy" },
        { handle: "refund-policy", foundAt: "https://checkout.example.com/policies/refund-policy" },
      ],
    });
  });

  it("doesn't count a not-found page served with HTTP 200", async () => {
    const r = await runCheck(
      catalogEligibilityCheck,
      ctxFor({
        "/": page("home-shopify-theme.html"),
        ...policies,
        "/policies/refund-policy": page("not-found-shopify-theme.html"),
      }),
    );
    expect(r.score).toBe(50);
    expect(r.detail).toMatch(/Missing: refund policy/);
    expect(r.evidence).toMatchObject({
      policies: [{}, {}, { handle: "refund-policy", foundAt: null, checked: [{ answer: "not-found-page" }] }],
    });
  });

  it("fails a password-protected store even with policies published", async () => {
    const r = await runCheck(
      catalogEligibilityCheck,
      ctxFor({
        "/": { body: "", status: 302, headers: { location: "/password" } },
        "/password": "<html>Opening soon</html>",
        ...policies,
      }),
    );
    expect(r.passed).toBe(false);
    expect(r.score).toBe(0);
    expect(r.evidence).toMatchObject({ passwordAt: ["https://example.com"] });
    expect(r.fixHint).toMatch(/storefront password/);
  });

  it("checks the Shopify store a headless profile hands carts to, including its password page", async () => {
    const r = await runCheck(
      catalogEligibilityCheck,
      ctxFor({
        "/": "<html>Headless home</html>",
        "/.well-known/ucp": {
          body: fixture("ucp-profile", "profile-hydrogen.json"),
          headers: { "content-type": "application/json" },
        },
        "https://checkout.example.com/": { body: "", status: 302, headers: { location: "/password" } },
        "https://checkout.example.com/password": "<html>Password</html>",
        ...policies,
      }),
    );
    expect(r.score).toBe(0);
    expect(r.evidence).toMatchObject({ passwordAt: ["https://checkout.example.com"] });
  });

  it("fails when a required policy is missing and names it", async () => {
    const { "/policies/refund-policy": _refund, ...twoPolicies } = policies;
    const r = await runCheck(catalogEligibilityCheck, ctxFor({ "/": page("home-shopify-theme.html"), ...twoPolicies }));
    expect(r.passed).toBe(false);
    expect(r.score).toBe(50);
    expect(r.fixHint).toMatch(/refund policy/);
  });
});
