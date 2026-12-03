import { describe, expect, it } from "vitest";
import { catalogEligibilityCheck } from "../src/catalog-eligibility.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture, type RouteMap } from "./helpers/mock-fetch.js";

const policies: RouteMap = {
  "/policies/terms-of-service": "<html>Terms</html>",
  "/policies/privacy-policy": "<html>Privacy</html>",
  "/policies/refund-policy": "<html>Refunds</html>",
};

describe("catalog-eligibility check", () => {
  it("passes when all three policies are published and there is no password", async () => {
    const r = await runCheck(catalogEligibilityCheck, ctxFor({ "/": "<html>Home</html>", ...policies }));
    expect(r.passed).toBe(true);
    expect(r.score).toBe(100);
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
    const r = await runCheck(catalogEligibilityCheck, ctxFor({ "/": "<html>Home</html>", ...twoPolicies }));
    expect(r.passed).toBe(false);
    expect(r.score).toBe(50);
    expect(r.fixHint).toMatch(/refund policy/);
  });
});
