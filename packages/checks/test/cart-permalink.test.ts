import { describe, expect, it } from "vitest";
import { cartPermalinkCheck } from "../src/cart-permalink.js";
import { redactLocation } from "../src/util/http.js";
import { runCheck } from "../src/index.js";
import { ctxFor, fixture, type RouteMap } from "./helpers/mock-fetch.js";

const liquidStore = (extra: RouteMap = {}): RouteMap => ({
  "/sitemap.xml": fixture("cart-permalink", "sitemap.xml"),
  "/products/wool-runner": fixture("cart-permalink", "pdp-liquid-product-group.html"),
  "/products/wool-runner.js": {
    body: fixture("cart-permalink", "products-wool-runner.js.json"),
    headers: { "content-type": "application/javascript" },
  },
  ...extra,
});

const redirect = (location: string, status = 302) => ({
  body: "",
  status,
  headers: { location },
});

const ucpProfile = {
  body: fixture("ucp-profile", "profile-shopify-2026-08-25.json"),
  headers: { "content-type": "application/json" },
};

const PASSWORD_HINT =
  "The cart handoff lands on your store's password page. Remove the storefront password so agents' carts reach checkout.";

describe("cart-permalink check", () => {
  it("passes through the /buy endpoint from the UCP profile with a real variant", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(
        liquidStore({
          "/.well-known/ucp": ucpProfile,
          "/buy/30674260066384:1": redirect("https://example.com/cart/c/abc123?key=secret", 303),
        }),
      ),
    );
    expect(r.passed).toBe(true);
    expect(r.score).toBe(100);
    expect(r.evidence).toMatchObject({
      sampledPdp: "https://example.com/products/wool-runner",
      variantId: "30674260066384",
      variantSource: "products-js",
      permalinkEndpoint: "https://example.com/buy",
      attempts: [{ via: "ucp", outcome: "handoff", location: "https://example.com/cart/…" }],
    });
    expect(JSON.stringify(r.evidence)).not.toContain("secret");
  });

  it("falls back to /cart/{id}:1 when no UCP permalink endpoint is advertised", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(liquidStore({ "/cart/30674260066384:1": redirect("https://example.com/checkouts/cn/abc123") })),
    );
    expect(r.passed).toBe(true);
    expect(r.score).toBe(90);
    expect(r.fixHint).toMatch(/dev\.ucp\.shopping\.permalink/);
  });

  it("scores 60 when the advertised endpoint fails but /cart permalinks work", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(
        liquidStore({
          "/.well-known/ucp": ucpProfile,
          "/buy/30674260066384:1": { body: "Not found", status: 404 },
          "/cart/30674260066384:1": redirect("/checkouts/cn/abc123"),
        }),
      ),
    );
    expect(r.score).toBe(60);
    expect(r.detail).toMatch(/The UCP permalink https:\/\/example\.com\/buy\/30674260066384:1 answered HTTP 404/);
  });

  it("uses the add-to-cart form's variant on a Hydrogen product page", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor({
        "/sitemap.xml": fixture("cart-permalink", "sitemap.xml"),
        "/products/wool-runner": fixture("cart-permalink", "pdp-hydrogen.html"),
        "/cart/50283605098803:1": redirect("https://checkout.example.dev/cart/c/tok?key=k"),
      }),
    );
    expect(r.passed).toBe(true);
    expect(r.evidence).toMatchObject({ variantSource: "product-form" });
  });

  it("follows a redirect that keeps the permalink path (locale prefix) before judging", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(
        liquidStore({
          "/cart/30674260066384:1": redirect("/en-us/cart/30674260066384:1", 301),
          "/en-us/cart/30674260066384:1": redirect("/checkouts/cn/xyz"),
        }),
      ),
    );
    expect(r.passed).toBe(true);
  });

  it("fails when the store rejects the permalink for a real variant", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(liquidStore({ "/cart/30674260066384:1": { body: "Gone", status: 410 } })),
    );
    expect(r.passed).toBe(false);
    expect(r.unscored).toBeUndefined();
    expect(r.detail).toMatch(/HTTP 410/);
    expect(r.fixHint).toMatch(/permalink/);
  });

  describe("when the advertised /buy permalink doesn't hand off and /cart answers 404", () => {
    const withBuy = (buy: RouteMap[string]) =>
      ctxFor(
        liquidStore({
          "/.well-known/ucp": ucpProfile,
          "/buy/30674260066384:1": buy,
          "/cart/30674260066384:1": { body: "Not found", status: 404 },
        }),
      );

    it("is unscored when /buy was rate-limited: a store may serve only its /buy endpoint", async () => {
      const r = await runCheck(cartPermalinkCheck, withBuy({ body: "", status: 429, headers: { "retry-after": "600" } }));
      expect(r.unscored).toBe("rate-limited");
      expect(r.evidence).toMatchObject({
        attempts: [
          { via: "ucp", outcome: "blocked", status: 429 },
          { via: "cart", outcome: "status", status: 404 },
        ],
      });
    });

    it("fails when /buy itself answered 404", async () => {
      const r = await runCheck(cartPermalinkCheck, withBuy({ body: "Not found", status: 404 }));
      expect(r.unscored).toBeUndefined();
      expect(r.passed).toBe(false);
      expect(r.score).toBe(0);
    });

    // The endpoint is on the storefront's own domain, so Catalog eligibility
    // doesn't see the store behind it: the password still costs points here.
    it.each(["/password", "/en/password"])("fails with the password fix when /buy lands on %s", async (path) => {
      const r = await runCheck(cartPermalinkCheck, withBuy(redirect(`https://shop.example.com${path}`)));
      expect(r.unscored).toBeUndefined();
      expect(r.passed).toBe(false);
      expect(r.score).toBe(0);
      expect(r.detail).toMatch(/ The store behind it shows a password page\.$/);
      expect(r.fixHint).toBe(PASSWORD_HINT);
    });
  });

  it.each(["/password", "/en/password"])("scores 60 with the password fix when /buy lands on %s and /cart works", async (path) => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(
        liquidStore({
          "/.well-known/ucp": ucpProfile,
          "/buy/30674260066384:1": redirect(`https://shop.example.com${path}`),
          "/cart/30674260066384:1": redirect("/checkouts/cn/abc123"),
        }),
      ),
    );
    expect(r.unscored).toBeUndefined();
    expect(r.score).toBe(60);
    expect(r.fixHint).toBe(PASSWORD_HINT);
  });

  describe("when the Shopify store at the advertised /buy endpoint, on another host, shows a password page", () => {
    // Catalog eligibility checks this store and counts its password, so the
    // endpoint is left out here: the password counts once.
    const hydrogenProfile = {
      body: fixture("ucp-profile", "profile-hydrogen.json"),
      headers: { "content-type": "application/json" },
    };
    const behind = (buy: RouteMap[string], cart: RouteMap[string], shopHome: RouteMap[string]) =>
      ctxFor(
        liquidStore({
          "/.well-known/ucp": hydrogenProfile,
          "https://checkout.example.com/buy/30674260066384:1": buy,
          "https://checkout.example.com/": shopHome,
          "/cart/30674260066384:1": cart,
        }),
      );
    const passwordHome = redirect("https://checkout.example.com/password");

    it.each([
      // A password-protected Shopify store sends /buy links to its homepage.
      ["redirects to the store's homepage", redirect("https://checkout.example.com/", 303), "https://checkout.example.com/"],
      ["redirects to its password page", redirect("https://checkout.example.com/password"), "https://checkout.example.com/password"],
      // The location is redacted to /en/… in the detail; the password is read before that.
      ["redirects to its localized password page", redirect("https://checkout.example.com/en/password"), "https://checkout.example.com/en/…"],
    ])("is left out of the score when /buy %s", async (_, buy, location) => {
      const r = await runCheck(
        cartPermalinkCheck,
        behind(buy, redirect("https://checkout.example.com/password"), passwordHome),
      );
      expect(r.unscored).toBe("password");
      expect(r.detail).toBe(
        `Couldn't check: GET https://checkout.example.com/buy/30674260066384:1 redirected to ${location} instead of a cart or checkout, and checkout.example.com shows a storefront password page. This check is left out of the score.`,
      );
      expect(r.fixHint).toMatch(/^Remove the storefront password .* The password counts once, under Shopify Catalog eligibility\.$/);
      expect(r.evidence).toMatchObject({ passwordAt: "checkout.example.com" });
    });

    it.each([
      ["redirects to the store's homepage", redirect("https://checkout.example.com/", 303)],
      ["redirects to its localized password page", redirect("https://checkout.example.com/en/password")],
    ])("passes at 90 without blaming /buy when it %s and /cart hands off", async (_, buy) => {
      const r = await runCheck(cartPermalinkCheck, behind(buy, redirect("/checkouts/cn/abc123"), passwordHome));
      expect(r.passed).toBe(true);
      expect(r.score).toBe(90);
      expect(r.detail).toMatch(
        /The UCP permalink https:\/\/checkout\.example\.com\/buy\/30674260066384:1 couldn't be checked, because checkout\.example\.com shows a storefront password page\.$/,
      );
      expect(r.fixHint).toMatch(/counts once, under Shopify Catalog eligibility/);
    });

    // /buy failing on its own keeps its penalty, even on a password-protected store.
    it.each([
      ["answers 404 and /cart works", { body: "Not found", status: 404 }, redirect("/checkouts/cn/abc123"), 60],
      ["answers 404 and so does /cart", { body: "Not found", status: 404 }, { body: "Not found", status: 404 }, 0],
      [
        "redirects to an unrelated page",
        redirect("https://checkout.example.com/collections/all", 303),
        { body: "Not found", status: 404 },
        0,
      ],
    ])("keeps the penalty when /buy %s", async (_, buy, cart, score) => {
      const r = await runCheck(cartPermalinkCheck, behind(buy, cart, passwordHome));
      expect(r.unscored).toBeUndefined();
      expect(r.score).toBe(score);
      expect(r.detail).not.toMatch(/couldn't be checked/);
    });

    it("still fails when that store's homepage shows no password page", async () => {
      const r = await runCheck(
        cartPermalinkCheck,
        behind(redirect("https://checkout.example.com/", 303), { body: "Not found", status: 404 }, "<html>Shop</html>"),
      );
      expect(r.unscored).toBeUndefined();
      expect(r.score).toBe(0);
      expect(r.detail).not.toMatch(/password/);
    });
  });

  describe("when the UCP profile can't be read, so the /buy endpoint is unknown", () => {
    const withProfile = (profile: RouteMap[string], cart: RouteMap[string]) =>
      ctxFor(liquidStore({ "/.well-known/ucp": profile, "/cart/30674260066384:1": cart }));
    const limited = { body: "", status: 429, headers: { "retry-after": "600" } };

    it("is unscored when the profile is rate-limited and /cart answers 404", async () => {
      const r = await runCheck(cartPermalinkCheck, withProfile(limited, { body: "Not found", status: 404 }));
      expect(r.unscored).toBe("rate-limited");
      expect(r.evidence).toMatchObject({
        blockedUrl: "https://example.com/.well-known/ucp",
        attempts: [{ via: "cart", outcome: "status", status: 404 }],
      });
    });

    it("passes at 90 when the profile is rate-limited and /cart works", async () => {
      const r = await runCheck(cartPermalinkCheck, withProfile(limited, redirect("/checkouts/cn/abc123")));
      expect(r.passed).toBe(true);
      expect(r.score).toBe(90);
      expect(r.detail).toMatch(/The UCP profile couldn't be read/);
    });

    it("fails when there is no profile (404) and /cart answers 404", async () => {
      const r = await runCheck(
        cartPermalinkCheck,
        withProfile({ body: "Not found", status: 404 }, { body: "Not found", status: 404 }),
      );
      expect(r.unscored).toBeUndefined();
      expect(r.passed).toBe(false);
      expect(r.score).toBe(0);
    });
  });

  it("passes at 90 without blaming /buy when /buy was rate-limited but /cart hands off", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(
        liquidStore({
          "/.well-known/ucp": ucpProfile,
          "/buy/30674260066384:1": { body: "", status: 429, headers: { "retry-after": "600" } },
          "/cart/30674260066384:1": redirect("/checkouts/cn/abc123"),
        }),
      ),
    );
    expect(r.passed).toBe(true);
    expect(r.score).toBe(90);
    expect(r.detail).toMatch(/The UCP permalink https:\/\/example\.com\/buy\/30674260066384:1 couldn't be checked \(HTTP 429\)/);
    expect(r.fixHint).toBeUndefined();
  });

  // A storefront whose own homepage is the password page is scored as before.
  it("names the password page when permalinks bounce to a password-protected homepage", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor(
        liquidStore({
          "/.well-known/ucp": ucpProfile,
          "/buy/30674260066384:1": redirect("/"),
          "/cart/30674260066384:1": redirect("/"),
          "/": redirect("/password"),
          "/password": "<html>Opening soon</html>",
        }),
      ),
    );
    expect(r.passed).toBe(false);
    expect(r.unscored).toBeUndefined();
    expect(r.score).toBe(0);
    expect(r.detail).toMatch(/The store behind it shows a password page/);
    expect(r.fixHint).toMatch(/password page/);
  });

  it("is unscored when the sitemap is rate-limited", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor({ "/sitemap.xml": { body: "", status: 429 } }),
    );
    expect(r.unscored).toBe("rate-limited");
  });

  it("is unscored when no variant ID can be found", async () => {
    const r = await runCheck(
      cartPermalinkCheck,
      ctxFor({
        "/sitemap.xml": fixture("cart-permalink", "sitemap.xml"),
        "/products/wool-runner": fixture("cart-permalink", "pdp-liquid-product-group.html"),
      }),
    );
    expect(r.unscored).toBe("no-sample");
  });
});

describe("redactLocation", () => {
  it("keeps the path up to the cart or checkout segment and drops tokens", () => {
    expect(redactLocation(new URL("https://shop.example.com/en-vn/checkouts/cn/tok123?key=s"))).toBe(
      "https://shop.example.com/en-vn/checkouts/…",
    );
    expect(redactLocation(new URL("https://shop.app/checkout/1104/cn/tok?_r=x"))).toBe("https://shop.app/checkout/…");
    expect(redactLocation(new URL("https://shop.example.com/password"))).toBe("https://shop.example.com/password");
  });
});
