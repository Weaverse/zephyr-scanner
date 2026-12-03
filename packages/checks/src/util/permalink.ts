import type { CheckContext } from "../types.js";
import { blockOf, fetchText, isPasswordPage, redactLocation, type Block } from "./http.js";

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

/**
 * Whether the store at `origin` answers its homepage with a storefront
 * password page. Used for the Shopify store a UCP permalink endpoint points
 * to; the Catalog eligibility check requests the same URL, so it is shared.
 */
export async function storefrontPasswordAt(ctx: Pick<CheckContext, "fetch">, origin: string): Promise<boolean> {
  const res = await fetchText(ctx, `${origin}/`);
  return !blockOf(res) && isPasswordPage(res.finalUrl);
}
