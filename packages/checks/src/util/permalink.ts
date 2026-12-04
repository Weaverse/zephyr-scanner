import type { CheckContext } from "../types.js";
import { fetchHome } from "./home.js";
import { blockOf, fetchText, isPasswordPage, redactLocation, type Block, type Fetched } from "./http.js";

const CART_OR_CHECKOUT_RE = /(?:^|\/)(?:carts?|checkouts?)(?:\/|$)/i;
const MAX_HOPS = 3;

export type PermalinkProbe =
  | { kind: "blocked"; block: Block }
  | { kind: "handoff"; status: number; location: string }
  /** `password`: the redirect goes to a storefront password page, read from the full URL before redaction. */
  | { kind: "elsewhere"; status: number; location: string; password: boolean }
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
      : { kind: "elsewhere", status: res.status, location: redactLocation(next), password: isPasswordPage(next.toString()) };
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

/**
 * The permalink redirected to a storefront password page, with or without a
 * locale prefix (`/password`, `/en/password`). The redacted location shortens
 * `/en/password` to `/en/…`, so this reads the flag set before redaction.
 */
export function landsOnPassword(probe: PermalinkProbe): boolean {
  return probe.kind === "elsewhere" && probe.password;
}

/**
 * The permalink redirected to the homepage or the password page of the store at
 * `host`, which is where a password-protected Shopify store sends /buy links.
 * Any other answer (a 404, a redirect elsewhere) is the permalink's own failure.
 */
export function leadsToPasswordPage(probe: PermalinkProbe, host: string): boolean {
  if (probe.kind !== "elsewhere") return false;
  const target = new URL(probe.location);
  return target.host === host && (target.pathname === "/" || landsOnPassword(probe));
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
 * The host of the Shopify store behind the storefront when Shopify Catalog
 * eligibility counts its storefront password: the store at the UCP profile's
 * permalink endpoint, on another origin than the storefront, whose homepage is
 * the password page. These are the same requests and conditions Catalog
 * eligibility uses, so a check left out for this password is always counted
 * there, once. Null otherwise: no endpoint, a password Catalog eligibility
 * doesn't see, or a storefront homepage that is itself the password page or
 * couldn't be read (those are scored as before).
 */
export async function catalogPasswordHost(
  ctx: Pick<CheckContext, "origin" | "fetch">,
  endpoint: string | undefined,
): Promise<string | null> {
  if (!endpoint) return null;
  const home = await fetchHome(ctx);
  if (blockOf(home) || passwordStateOf(home).state === "password") return null;
  const shop = new URL(endpoint);
  if (shop.origin === new URL(home.finalUrl || ctx.origin).origin) return null;
  return (await storefrontPassword(ctx, shop.origin)).state === "password" ? shop.host : null;
}
