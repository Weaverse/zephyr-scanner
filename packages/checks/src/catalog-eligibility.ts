import type { Check, CheckContext } from "./types.js";
import { blockOf, blockedResult, fetchText, isPasswordPage, type Block, type Fetched } from "./util/http.js";
import { fetchHome } from "./util/home.js";
import { passwordStateOf, storefrontPassword, type PasswordState } from "./util/permalink.js";
import { loadUcp } from "./util/ucp.js";

interface Policy {
  handle: string;
  label: string;
  /** Matches a title or heading that names the policy on a store's own page. */
  named: RegExp;
}

/** Policies Shopify's AI channels require, at the paths Shopify serves them. */
export const REQUIRED_POLICIES: ReadonlyArray<Policy> = [
  { handle: "terms-of-service", label: "terms of service", named: /\bterms\b/i },
  { handle: "privacy-policy", label: "privacy policy", named: /\bprivacy\b/i },
  { handle: "refund-policy", label: "refund policy", named: /\b(?:refund|return)/i },
];

/**
 * How an origin answered /policies/{handle}. "found" and "redirected-named"
 * (the store's own page for the policy) count as published.
 */
type PolicyAnswer =
  | "found"
  | "redirected-named"
  | "redirected"
  | "password"
  | "not-found-page"
  | "blocked"
  | `http-${number}`;

type PolicyResult = {
  handle: string;
  label: string;
  foundAt: string | null;
  checked: Array<{ url: string; answer: PolicyAnswer; finalUrl?: string }>;
  block?: Block;
};

const NOT_FOUND_RE = /\b404\b|not found/i;

/**
 * Whether the final response is the policy page. In live captures, Shopify
 * themes and Hydrogen storefronts answer HTTP 200 at /policies/{handle}, at
 * most after a locale redirect (/en-us/policies/refund-policy), and missing
 * policies get a not-found page ("404 Not Found", "Page not found"). Some
 * Hydrogen themes title policy pages with the shop name alone, so the
 * policy's name isn't required there.
 */
function policyAnswer(res: Fetched, requested: string, policy: Policy): PolicyAnswer {
  if (isPasswordPage(res.finalUrl)) return "password";
  const final = new URL(res.finalUrl);
  if (!final.pathname.replace(/\/+$/, "").endsWith(`/policies/${policy.handle}`)) {
    return isOwnPolicyPage(res, new URL(requested), final, policy) ? "redirected-named" : "redirected";
  }
  if (res.status !== 200) return `http-${res.status}`;
  return isNotFoundPage(res.body) ? "not-found-page" : "found";
}

/**
 * A headless store may send Shopify's policy path to its own legal page (live
 * capture: /policies/terms-of-service to /pages/terms-and-conditions, titled
 * "… - Terms & Conditions"). That publishes the policy when the redirect stays
 * on the site (www. added or dropped is fine), doesn't land on the homepage,
 * and the page's title or main heading names the policy.
 */
function isOwnPolicyPage(res: Fetched, from: URL, to: URL, policy: Policy): boolean {
  const site = (host: string) => host.toLowerCase().replace(/^www\./, "");
  return (
    site(to.hostname) === site(from.hostname) &&
    to.pathname !== "/" &&
    res.status === 200 &&
    !isNotFoundPage(res.body) &&
    titleAndHeadings(res.body).some((text) => policy.named.test(text))
  );
}

/** The document title and the h1 headings, as text. */
function titleAndHeadings(html: string): string[] {
  const headEnd = html.search(/<\/head>/i);
  const title = (headEnd >= 0 ? html.slice(0, headEnd) : html).match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const headings = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => m[1] ?? "");
  return [title, ...headings].map((text) => text.replace(/<[^>]+>/g, " "));
}

/** The document title or a main heading says the page wasn't found. */
function isNotFoundPage(html: string): boolean {
  return titleAndHeadings(html).some((text) => NOT_FOUND_RE.test(text));
}

async function findPolicy(
  ctx: Pick<CheckContext, "fetch">,
  origins: string[],
  policy: Policy,
): Promise<PolicyResult> {
  const { handle, label } = policy;
  let block: Block | undefined;
  const checked: PolicyResult["checked"] = [];
  for (const origin of origins) {
    const url = new URL(`/policies/${policy.handle}`, origin).toString();
    const res = await fetchText(ctx, url);
    const b = blockOf(res);
    if (b) {
      block ??= b;
      checked.push({ url, answer: "blocked" });
      continue;
    }
    const answer = policyAnswer(res, url, policy);
    checked.push({ url, answer, ...(res.finalUrl !== url ? { finalUrl: res.finalUrl } : {}) });
    if (answer === "found" || answer === "redirected-named") return { handle, label, foundAt: res.finalUrl, checked };
  }
  return { handle, label, foundAt: null, checked, block };
}

/**
 * Shopify's AI channels need the terms of service, privacy and refund
 * policies completed
 * (https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts),
 * and Shopify Catalog, which feeds them, excludes products behind a storefront
 * password (https://help.shopify.com/en/manual/shopify-catalog/requirements).
 * Policies are looked up on the storefront domain, then on the Shopify store
 * the UCP profile hands carts to; the password check covers both. When a
 * request the result depends on was blocked, the check is unscored unless
 * something already seen fails it.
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
    const brandState = passwordStateOf(home);
    // Without the profile, the Shopify store behind a headless storefront is
    // unknown: its password and policies can't be checked.
    if (ucp.kind === "blocked" && brandState.state !== "password") return blockedResult(ucp.block);
    const shopOrigin =
      ucp.kind === "ok" && ucp.profile.permalinkEndpoint ? new URL(ucp.profile.permalinkEndpoint).origin : null;
    const origins = [brandOrigin, ...(shopOrigin && shopOrigin !== brandOrigin ? [shopOrigin] : [])];

    const states: Array<[string, PasswordState]> = [[brandOrigin, brandState]];
    if (origins[1]) states.push([origins[1], await storefrontPassword(ctx, origins[1])]);
    const passwordAt = states.filter(([, p]) => p.state === "password").map(([origin]) => origin);
    const passwordUnknown = states.flatMap(([origin, p]) => (p.state === "unknown" ? [{ origin, block: p.block }] : []));

    const policies: PolicyResult[] = [];
    for (const policy of REQUIRED_POLICIES) policies.push(await findPolicy(ctx, origins, policy));
    const found = policies.filter((p) => p.foundAt);
    // Not found, and every origin answered: missing. Not found but blocked somewhere: unknown.
    const missing = policies.filter((p) => !p.foundAt && !p.block);
    const unknown = policies.filter((p) => !p.foundAt && p.block);
    const evidence = {
      passwordAt,
      passwordUnknown: passwordUnknown.map((p) => p.origin),
      policies: policies.map(({ block: _b, ...p }) => p),
      checkedOrigins: origins,
    };

    // Agents need all three policies and no password. A password page or a
    // missing policy fails the check whatever couldn't be checked; otherwise
    // anything unknown leaves it unscored.
    if (passwordAt.length === 0 && missing.length === 0 && (unknown.length > 0 || passwordUnknown.length > 0)) {
      return blockedResult((passwordUnknown[0]?.block ?? unknown[0]!.block)!, evidence);
    }
    const score = passwordAt.length > 0 ? 0 : missing.length === 0 ? 100 : found.length * 25;
    const labels = (list: PolicyResult[]) => list.map((p) => p.label).join(", ");
    const parts = [
      passwordAt.length > 0
        ? `A storefront password page is in the way (${passwordAt.join(", ")}).`
        : passwordUnknown.length > 0
          ? `Couldn't check ${passwordUnknown.map((p) => p.origin).join(" and ")} for a storefront password.`
          : "No storefront password.",
      ...(missing.length === 0 && unknown.length === 0
        ? ["Terms of service, privacy and refund policies are published."]
        : []),
      ...(missing.length > 0
        ? [`Missing: ${labels(missing)} (looked for /policies/{handle} on ${origins.join(" and ")}).`]
        : []),
      ...(unknown.length > 0 ? [`Couldn't check: ${labels(unknown)}.`] : []),
    ];
    return {
      passed: score >= 60,
      score,
      detail: parts.join(" "),
      evidence,
      fixHint:
        passwordAt.length > 0
          ? "Remove the storefront password: in Shopify admin, go to Online Store and change the access setting from Private to Public. Shopify Catalog leaves out products behind a password, so agents can't sell them."
          : missing.length > 0
            ? `Complete the missing policies in Shopify admin (Settings > Policies): ${labels(missing)}. Shopify's AI channels require all three. A headless storefront should also serve them at /policies/{handle}, or redirect that path to its own page for the policy.`
            : undefined,
    };
  },
};
