import type { CheckContext } from "../types.js";
import { fetchHome } from "./home.js";
import { blockOf, fetchText, isPasswordPage, redactLocation, type Block, type Fetched } from "./http.js";

const CART_OR_CHECKOUT_RE = /(?:^|\/)(?:carts?|checkouts?)(?:\/|$)/i;
const MAX_HOPS = 3;

export type PermalinkProbe =
  | { kind: "blocked"; block: Block }
  | { kind: "handoff"; status: number; location: string }
  | { kind: "elsewhere"; status: number; location: string }
  | { kind: "status"; status: number };

/**
 * GET a permalink without following redirects. Redirects that keep the
 * permalink path (host canonicalisation, locale prefixes) are followed; the
 * first redirect anywhere else decides: a cart or checkout URL is a handoff.
 */
export async function probePermalink(
  ctx: Pick<CheckContext, "fetch">,
  permalink: string,
): Promise<PermalinkProbe> {
  const permalinkPath = new URL(permalink).pathname;
  let current = permalink;
  let lastStatus = 0;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const res = await fetchText(ctx, current, { redirect: "manual" });
    const block = blockOf(res);
    if (block) return { kind: "blocked", block };
    lastStatus = res.status;
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) {
      return { kind: "status", status: res.status };
    }
    const next = new URL(location, current);
    if (safeDecode(next.pathname).endsWith(permalinkPath) && next.toString() !== current) {
      current = next.toString();
      continue;
    }
    return CART_OR_CHECKOUT_RE.test(next.pathname)
      ? { kind: "handoff", status: res.status, location: redactLocation(next) }
      : { kind: "elsewhere", status: res.status, location: redactLocation(next) };
  }
  return { kind: "status", status: lastStatus };
}

function safeDecode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** `{endpoint}/{variant_id}:1`, the UCP permalink format Shopify documents. */
export function permalinkFor(endpoint: string, variantId: string): string {
  return `${endpoint.replace(/\/+$/, "")}/${variantId}:1`;
}

/** Plain-English outcome of a permalink request, for result details. */
export function describeProbe(probe: PermalinkProbe): string {
  switch (probe.kind) {
    case "handoff":
      return `redirected to a cart or checkout (HTTP ${probe.status} to ${probe.location})`;
    case "elsewhere":
      return `redirected to ${probe.location} instead of a cart or checkout`;
    case "status":
      return `answered HTTP ${probe.status} instead of redirecting to a cart or checkout`;
    case "blocked":
      return `couldn't be checked (HTTP ${probe.block.status || probe.block.error || "error"})`;
  }
}

/** The permalink redirected to a storefront password page. */
export function landsOnPassword(probe: PermalinkProbe): boolean {
  if (probe.kind !== "elsewhere") return false;
  const path = probe.location.replace(/^https?:\/\/[^/]+/, "").replace(/\/…$/, "");
  return path.endsWith("/password");
}

/** What a store's homepage says about a storefront password. */
export type PasswordState =
  | { state: "password" }
  | { state: "open" }
  /** The page wasn't seen: the request was blocked or failed. */
  | { state: "unknown"; block: Block };

/**
 * Read the password state from a homepage response: a password-protected
 * Shopify store redirects every page to /password. Blocked requests and
 * server errors don't show the page, so the state is unknown.
 */
export function passwordStateOf(home: Fetched): PasswordState {
  const block = blockOf(home);
  if (block) return { state: "unknown", block };
  if (isPasswordPage(home.finalUrl)) return { state: "password" };
  if (home.status >= 500) {
    return { state: "unknown", block: { reason: "unreachable", url: home.url, status: home.status, error: `HTTP ${home.status}` } };
  }
  return { state: "open" };
}

/**
 * The password state of the store at `origin`. Used for the Shopify store a
 * UCP permalink endpoint points to; Catalog eligibility, headless wiring and
 * the cart permalink request the same URL, so it is shared.
 */
export async function storefrontPassword(ctx: Pick<CheckContext, "fetch">, origin: string): Promise<PasswordState> {
  return passwordStateOf(await fetchText(ctx, `${origin}/`));
}

/**
 * Whether `target` belongs to the Shopify store behind the storefront: a
 * different host from the one scanned and from where its homepage ended up.
 * A storefront whose own homepage is the password page is scored as before,
 * so nothing counts as behind it.
 */
async function behindStorefront(ctx: Pick<CheckContext, "origin" | "fetch">, target: URL): Promise<boolean> {
  const home = await fetchHome(ctx);
  if (passwordStateOf(home).state === "password") return false;
  const storefrontHosts = [new URL(ctx.origin).host, new URL(home.finalUrl || ctx.origin).host];
  return !storefrontHosts.includes(target.host);
}

/**
 * The host of a storefront password page on the Shopify store behind the
 * storefront, when a request ended there (`finalUrl` after redirects), or null.
 * A storefront password counts once, in Shopify Catalog eligibility, so checks
 * that only reach this page are left out of the score.
 */
export async function passwordPageBehind(
  ctx: Pick<CheckContext, "origin" | "fetch">,
  finalUrl: string,
): Promise<string | null> {
  if (!isPasswordPage(finalUrl)) return null;
  const target = new URL(finalUrl);
  return (await behindStorefront(ctx, target)) ? target.host : null;
}

/**
 * The host of the Shopify store behind the storefront when a permalink ends on
 * its password page: the redirect goes to /password, or to another page of a
 * store whose homepage is the password page (a password-protected Shopify store
 * sends /buy links to its homepage). Null for any other outcome.
 */
export async function permalinkPasswordHost(
  ctx: Pick<CheckContext, "origin" | "fetch">,
  probe: PermalinkProbe,
): Promise<string | null> {
  if (probe.kind !== "elsewhere") return null;
  const target = new URL(probe.location);
  if (!(await behindStorefront(ctx, target))) return null;
  if (landsOnPassword(probe)) return target.host;
  return (await storefrontPassword(ctx, target.origin)).state === "password" ? target.host : null;
}
