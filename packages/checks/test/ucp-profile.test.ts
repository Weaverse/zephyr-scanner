import { describe, expect, it } from "vitest";
import { ucpProfileCheck } from "../src/ucp-profile.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture, type RouteMap } from "./helpers/mock-fetch.js";

const json = (name: string) => ({
  body: fixture("ucp-profile", name),
  headers: { "content-type": "application/json" },
});
const LINK_HEADER = '</.well-known/ucp>; rel="ucp"; version="2026-08-25"';
const homeWith = (headers: Record<string, string> = {}, file = "home-no-link.html") => ({
  body: fixture("ucp-profile", file),
  headers: { "content-type": "text/html", ...headers },
});

async function check(routes: RouteMap) {
  return runCheck(ucpProfileCheck, ctxFor(routes));
}

describe("ucp-profile check", () => {
  it("scores 100 for Shopify's 2026-08-25 profile advertised with a rel=ucp Link header", async () => {
    const r = await check({
      "/": homeWith({ link: `<https://cdn.shopify.com>; rel="preconnect", ${LINK_HEADER}` }),
      "/.well-known/ucp": json("profile-shopify-2026-08-25.json"),
    });
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({
      version: "2026-08-25",
      versionKnown: true,
      coreCapabilities: { missing: [] },
      paymentHandlers: 3,
      relUcp: { source: "header" },
    });
  });

  it("accepts a <link rel=ucp> tag and empty payment handler registries (Hydrogen)", async () => {
    const r = await check({
      "/": homeWith({}, "home-with-link.html"),
      "/.well-known/ucp": json("profile-hydrogen.json"),
    });
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({ paymentHandlers: 0, relUcp: { source: "tag" } });
  });

  it("loses the rel=ucp points when the homepage doesn't advertise the profile", async () => {
    const r = await check({
      "/": homeWith(),
      "/.well-known/ucp": json("profile-shopify-2026-08-25.json"),
    });
    expect(r.score).toBe(85);
    expect(r.passed).toBe(true);
    expect(r.fixHint).toMatch(/rel="ucp"/);
  });

  // Every older release on the UCP releases page, v2026-01-11 included.
  it.each(["2026-04-08", "2026-01-23", "2026-01-11"])(
    "earns the released-version points on %s and scores coverage of the core capabilities",
    async (version) => {
      const profile = JSON.parse(fixture("ucp-profile", "profile-shopify-2026-08-25.json"));
      profile.ucp.version = version;
      for (const cap of ["dev.ucp.shopping.order", "dev.ucp.common.ask", "dev.ucp.shopping.permalink"]) {
        delete profile.ucp.capabilities[cap];
      }
      const r = await check({
        "/": homeWith({ link: LINK_HEADER }),
        "/.well-known/ucp": { body: JSON.stringify(profile), headers: { "content-type": "application/json" } },
      });
      expect(r.evidence).toMatchObject({
        version,
        versionKnown: true,
        coreCapabilities: {
          missing: ["dev.ucp.shopping.order", "dev.ucp.shopping.permalink", "dev.ucp.common.ask"],
        },
      });
      expect(r.score).toBe(Math.round(100 - (15 * 3) / 7));
      expect(r.fixHint).toBe("Advertise order, permalink, Ask in ucp.capabilities.");
    },
  );

  it("fails the non-spec flat shape", async () => {
    const r = await check({ "/": homeWith(), "/.well-known/ucp": json("profile-flat.json") });
    expect(r.passed).toBe(false);
    expect(r.score).toBe(10);
    expect(r.detail).toMatch(/not the UCP 2026-08-25 profile shape/);
  });

  it("fails when there is no profile, quoting a store's JSON error rather than saying not found", async () => {
    const r = await check({
      "/.well-known/ucp": {
        body: '{"error":"Shopify UCP profile unavailable"}',
        status: 403,
        headers: { "content-type": "application/json" },
      },
    });
    expect(r.score).toBe(0);
    expect(r.unscored).toBeUndefined();
    expect(r.detail).toContain("HTTP 403: Shopify UCP profile unavailable");
    expect(r.detail).not.toMatch(/not found/i);
  });

  it("fails on invalid JSON", async () => {
    const r = await check({ "/": homeWith(), "/.well-known/ucp": { body: "<html>", headers: { "content-type": "text/html" } } });
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/not JSON/);
  });
});
