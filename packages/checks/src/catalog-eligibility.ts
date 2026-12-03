import type { Check, CheckContext } from "./types.js";
import { blockOf, blockedResult, fetchText, type Block } from "./util/http.js";
import { fetchHome } from "./util/home.js";
import { loadUcp } from "./util/ucp.js";

/** Policies Shopify Catalog requires, at the paths Shopify serves them. */
export const REQUIRED_POLICIES: ReadonlyArray<{ handle: string; label: string }> = [
  { handle: "terms-of-service", label: "terms of service" },
  { handle: "privacy-policy", label: "privacy policy" },
  { handle: "refund-policy", label: "refund policy" },
];

function isPasswordPage(url: string): boolean {
  try {
    return new URL(url).pathname.replace(/\/+$/, "").endsWith("/password");
  } catch {
    return false;
  }
}

type PolicyResult = { handle: string; label: string; foundAt: string | null; block?: Block };

async function findPolicy(
  ctx: Pick<CheckContext, "fetch">,
  origins: string[],
  policy: { handle: string; label: string },
): Promise<PolicyResult> {
  let block: Block | undefined;
  for (const origin of origins) {
    const url = new URL(`/policies/${policy.handle}`, origin).toString();
    const res = await fetchText(ctx, url);
    const b = blockOf(res);
    if (b) {
      block ??= b;
      continue;
    }
    if (res.status === 200 && !isPasswordPage(res.finalUrl)) return { ...policy, foundAt: url };
  }
  return { ...policy, foundAt: null, block };
}

/**
 * Shopify Catalog, which feeds AI shopping agents, needs the terms of
 * service, privacy and refund policies completed and excludes products behind
 * a storefront password
 * (https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts).
 * Policies are looked up on the storefront domain, then on the Shopify store
 * the UCP profile hands carts to; the password check covers both.
 */
export const catalogEligibilityCheck: Check = {
  id: "catalog-eligibility",
  name: "Shopify Catalog eligibility",
  category: "commerce",
  severity: "important",
  async run(ctx) {
    const [home, ucp] = await Promise.all([fetchHome(ctx), loadUcp(ctx)]);
    const homeBlock = blockOf(home);
    if (homeBlock) return blockedResult(homeBlock);

    const brandOrigin = new URL(home.finalUrl || ctx.origin).origin;
    const shopOrigin =
      ucp.kind === "ok" && ucp.profile.permalinkEndpoint ? new URL(ucp.profile.permalinkEndpoint).origin : null;
    const origins = [brandOrigin, ...(shopOrigin && shopOrigin !== brandOrigin ? [shopOrigin] : [])];

    const passwordAt: string[] = [];
    if (isPasswordPage(home.finalUrl)) passwordAt.push(brandOrigin);
    if (shopOrigin && shopOrigin !== brandOrigin) {
      const shopHome = await fetchText(ctx, `${shopOrigin}/`);
      if (!blockOf(shopHome) && isPasswordPage(shopHome.finalUrl)) passwordAt.push(shopOrigin);
    }

    const policies: PolicyResult[] = [];
    for (const policy of REQUIRED_POLICIES) policies.push(await findPolicy(ctx, origins, policy));
    const missing = policies.filter((p) => !p.foundAt);
    const unknown = missing.filter((p) => p.block);
    if (passwordAt.length === 0 && unknown.length > 0 && unknown.length === missing.length) {
      return blockedResult(unknown[0]!.block!, { policies: policies.map(({ block: _b, ...p }) => p) });
    }

    const found = policies.length - missing.length;
    // Catalog needs all three policies and no password: anything less fails,
    // with partial credit per published policy.
    const score = passwordAt.length > 0 ? 0 : found === policies.length ? 100 : found * 25;
    const parts = [
      passwordAt.length > 0
        ? `A storefront password page is in the way (${passwordAt.join(", ")}).`
        : "No storefront password.",
      missing.length === 0
        ? "Terms of service, privacy and refund policies are published."
        : `Missing: ${missing.map((p) => p.label).join(", ")} (looked for /policies/{handle} on ${origins.join(" and ")}).`,
    ];
    return {
      passed: score >= 60,
      score,
      detail: parts.join(" "),
      evidence: {
        passwordAt,
        policies: policies.map(({ block: _b, ...p }) => p),
        checkedOrigins: origins,
      },
      fixHint:
        passwordAt.length > 0
          ? "Remove the storefront password (Online Store > Preferences in Shopify admin). Shopify Catalog leaves out products behind a password, so agents can't sell them."
          : missing.length > 0
            ? `Complete the missing policies in Shopify admin (Settings > Policies): ${missing.map((p) => p.label).join(", ")}. Shopify Catalog requires all three. A headless storefront should also serve them at /policies/{handle}.`
            : undefined,
    };
  },
};
