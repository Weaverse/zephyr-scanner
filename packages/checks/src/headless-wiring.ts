import type { Check } from "./types.js";
import { blockOf, blockedResult } from "./util/http.js";
import { detectStack, fetchHome, STACK_LABELS, ucpLinkOf, type Stack } from "./util/home.js";
import {
  describeProbe,
  landsOnPassword,
  passwordStateOf,
  permalinkFor,
  permalinkPasswordHost,
  probePermalink,
  storefrontPassword,
} from "./util/permalink.js";
import { loadUcp } from "./util/ucp.js";
import { sampleVariant } from "./util/variant.js";

// The profile loads on the storefront domain 50, rel="ucp" is advertised 20,
// the profile's /buy permalink reaches checkout 30. Parts that couldn't be
// tested are left out and the rest scaled to 100.
const PROFILE_POINTS = 50;
const REL_POINTS = 20;
const PERMALINK_POINTS = 30;

/** The storefront's stack, or "unknown" when the homepage didn't load. */
type StackKey = Stack | "unknown";

const PROFILE_FIX: Record<StackKey, string> = {
  liquid:
    "Shopify serves /.well-known/ucp for theme storefronts. If it's missing, check that this domain is connected to your Shopify store.",
  "hydrogen-oxygen":
    "On Oxygen, Shopify answers /.well-known/ucp on your domain before requests reach your app. If it's missing or refused, check that the storefront is connected to the right Shopify store.",
  hydrogen:
    "Call handleShopifyRoutes in your Hydrogen server (Hydrogen 2026.10.0 or later). It serves /.well-known/ucp on your domain and forwards /buy permalinks to your Shopify store.",
  nextjs:
    "Proxy /.well-known/ucp and /buy/* from this domain to your Shopify store's domain so agents find your UCP profile and permalinks here.",
  other:
    "Proxy /.well-known/ucp and /buy/* from this domain to your Shopify store's domain so agents find your UCP profile and permalinks here.",
  unknown:
    "Serve /.well-known/ucp on this domain. Shopify themes and Hydrogen storefronts on Oxygen get it automatically. Hydrogen elsewhere serves it with handleShopifyRoutes, and other headless storefronts can proxy it from your Shopify store's domain.",
};

const REL_FIX: Record<Stack, string> = {
  liquid: 'Send a Link: </.well-known/ucp>; rel="ucp" header or add <link rel="ucp" href="/.well-known/ucp"> to your theme.',
  "hydrogen-oxygen":
    'Upgrade to Hydrogen 2026.10.4 or later and keep the requestContext.applyResponseHeaders() call on your final response, as Shopify\'s Hydrogen template does in app/root.tsx. It adds Link: </.well-known/ucp>; rel="ucp" to every response.',
  hydrogen:
    'Upgrade to Hydrogen 2026.10.4 or later and keep the requestContext.applyResponseHeaders() call on your final response, as Shopify\'s Hydrogen template does in app/root.tsx. It adds Link: </.well-known/ucp>; rel="ucp" to every response.',
  nextjs: 'Add <link rel="ucp" href="/.well-known/ucp"> to your pages or send a Link: </.well-known/ucp>; rel="ucp" header.',
  other: 'Send a Link: </.well-known/ucp>; rel="ucp" header or add <link rel="ucp" href="/.well-known/ucp"> to your pages.',
};

const PASSWORD_FIX =
  "The Shopify store behind your /buy permalinks shows a password page, so agents' carts can't reach checkout. Remove the storefront password: in Shopify admin, go to Online Store and change the access setting from Private to Public.";

/** The /buy part is left out: the password counts once, in Shopify Catalog eligibility. */
const PASSWORD_BEHIND_FIX =
  "Remove the storefront password from the Shopify store behind your /buy permalinks so agents' carts reach checkout. The password counts once, under Shopify Catalog eligibility.";

const passwordPart = (host: string) =>
  `the /buy permalink couldn't be checked, because ${host} shows a storefront password page`;

const PERMALINK_FIX: Record<StackKey, string> = {
  liquid: "Shopify handles /buy permalinks for theme storefronts. If they fail, check your store's domain and checkout settings.",
  "hydrogen-oxygen": "Keep handleShopifyRoutes in your server so /buy permalinks redirect to checkout.",
  hydrogen: "Keep handleShopifyRoutes in your server so /buy permalinks redirect to checkout.",
  nextjs: "Proxy /buy/* to your Shopify store, or point the profile's permalink endpoint at a domain that serves it.",
  other: "Proxy /buy/* to your Shopify store, or point the profile's permalink endpoint at a domain that serves it.",
  unknown:
    "Make /buy permalinks redirect to checkout. Shopify themes do this automatically, Hydrogen storefronts keep handleShopifyRoutes, and other headless storefronts can proxy /buy/* to your Shopify store.",
};

/**
 * On the storefront's own domain: the UCP profile loads, rel="ucp" points to
 * it, and the profile's /buy permalink reaches checkout. Shopify themes get
 * all three by default; headless storefronts must wire them
 * (https://shopify.dev/docs/api/hydrogen/latest/request-handling/handle-shopify-routes).
 */
export const headlessWiringCheck: Check = {
  id: "headless-wiring",
  name: "Headless storefront wiring",
  category: "commerce",
  severity: "critical",
  async run(ctx) {
    const [home, ucp] = await Promise.all([fetchHome(ctx), loadUcp(ctx)]);
    if (ucp.kind === "blocked") return blockedResult(ucp.block);
    // Only a homepage that loaded says how the storefront is built and
    // whether it advertises rel="ucp"; otherwise both are left out.
    const homeLoaded = !blockOf(home) && home.status >= 200 && home.status < 300;
    const stack: StackKey = homeLoaded ? detectStack(home) : "unknown";
    const host = new URL(ctx.origin).host;

    let points = 0;
    let available = PROFILE_POINTS;
    const parts: string[] = [];
    const fixes: string[] = [];

    const profileOk = ucp.kind === "ok" && ucp.profile.missing.length === 0;
    if (profileOk) {
      points += PROFILE_POINTS;
      parts.push(`The UCP profile loads on ${host}`);
    } else {
      parts.push(
        ucp.kind === "missing"
          ? `No UCP profile on ${host} (${ucp.detail})`
          : `/.well-known/ucp on ${host} isn't a valid UCP profile`,
      );
      fixes.push(PROFILE_FIX[stack]);
    }

    const relUcp = homeLoaded ? ucpLinkOf(home) : null;
    if (stack !== "unknown") {
      available += REL_POINTS;
      if (relUcp) {
        points += REL_POINTS;
        parts.push(`rel="ucp" is advertised in ${relUcp.source === "header" ? "the Link header" : "a <link> tag"}`);
      } else {
        parts.push('rel="ucp" is not advertised');
        fixes.push(REL_FIX[stack]);
      }
    }

    let permalinkEvidence: Record<string, unknown> | null = null;
    const endpoint = ucp.kind === "ok" ? ucp.profile.permalinkEndpoint : undefined;
    if (!profileOk || !endpoint) {
      available += PERMALINK_POINTS;
      if (profileOk) {
        parts.push("the profile advertises no /buy permalink endpoint");
        fixes.push("Advertise dev.ucp.shopping.permalink with your /buy endpoint in the UCP profile.");
      }
    } else if (
      new URL(endpoint).origin !== new URL(home.finalUrl || ctx.origin).origin &&
      (await storefrontPassword(ctx, new URL(endpoint).origin)).state === "password"
    ) {
      // The store the permalinks point to is password-protected: no variant
      // needed to know the handoff can't work. The password counts once, in
      // Shopify Catalog eligibility, so the part is left out, unless the
      // storefront's own homepage is the password page (scored as before).
      const shopHost = new URL(endpoint).host;
      if (passwordStateOf(home).state === "password") {
        available += PERMALINK_POINTS;
        parts.push(`the /buy permalink's store (${shopHost}) shows a password page`);
        fixes.push(PASSWORD_FIX);
      } else {
        permalinkEvidence = { outcome: "password", passwordAt: shopHost };
        parts.push(passwordPart(shopHost));
        fixes.push(PASSWORD_BEHIND_FIX);
      }
    } else {
      const variant = await sampleVariant(ctx);
      if (variant.kind === "ok") {
        const url = permalinkFor(endpoint, variant.id);
        const probe = await probePermalink(ctx, url);
        permalinkEvidence = { url, outcome: probe.kind, ...(probe.kind === "blocked" ? {} : { status: probe.status }) };
        const passwordHost = await permalinkPasswordHost(ctx, probe);
        if (passwordHost) {
          permalinkEvidence.passwordAt = passwordHost;
          parts.push(passwordPart(passwordHost));
          fixes.push(PASSWORD_BEHIND_FIX);
        } else if (probe.kind !== "blocked") {
          available += PERMALINK_POINTS;
          if (probe.kind === "handoff") {
            points += PERMALINK_POINTS;
            parts.push(`the /buy permalink ${describeProbe(probe)}`);
          } else {
            parts.push(`the /buy permalink ${url} ${describeProbe(probe)}`);
            fixes.push(landsOnPassword(probe) ? PASSWORD_FIX : PERMALINK_FIX[stack]);
          }
        } else {
          parts.push("the /buy permalink couldn't be checked");
        }
      } else if (variant.kind === "blocked") {
        parts.push("the /buy permalink couldn't be checked");
      } else {
        parts.push("the /buy permalink wasn't tested (no product variant to use)");
      }
    }

    const score = Math.round((points / available) * 100);
    return {
      passed: score >= 60,
      score,
      detail: `${parts.join("; ")}. ${
        stack === "unknown"
          ? "The homepage didn't load, so the storefront type wasn't detected."
          : `Detected ${STACK_LABELS[stack]}.`
      }`,
      evidence: {
        stack: stack === "unknown" ? null : stack,
        profileOnDomain: profileOk,
        relUcp,
        permalinkEndpoint: endpoint ?? null,
        permalink: permalinkEvidence,
      },
      fixHint: fixes.length > 0 ? fixes.join(" ") : undefined,
    };
  },
};
