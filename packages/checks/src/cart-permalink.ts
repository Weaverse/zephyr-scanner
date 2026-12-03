import type { Check, CheckContext } from "./types.js";
import {
  blockOf,
  blockedResult,
  fetchText,
  redactLocation,
  unscoredResult,
  type Block,
} from "./util/http.js";
import { samplePdp } from "./util/pdp.js";
import { findVariant } from "./util/variant.js";

const CART_OR_CHECKOUT_RE = /(?:^|\/)(?:carts?|checkouts?)(?:\/|$)/i;
const MAX_HOPS = 3;
const FIX_HINT =
  "Support Shopify cart permalinks (/cart/{variant_id}:{quantity}) on your storefront domain so an agent can hand a ready-made cart to checkout.";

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

export const cartPermalinkCheck: Check = {
  id: "cart-permalink",
  name: "Cart permalink hands off to checkout",
  category: "checkout",
  severity: "important",
  async run(ctx) {
    const pdp = await samplePdp(ctx);
    if (pdp.kind === "blocked") return blockedResult(pdp.block);
    if (pdp.kind === "missing") {
      return unscoredResult(
        "no-sample",
        `Couldn't check: there was no product page to take a variant from (${pdp.detail}). This check is left out of the score.`,
        "Publish a sitemap that lists your product pages so agents can find products to add to a cart.",
      );
    }

    const variant = await findVariant(ctx, pdp);
    if (variant.kind === "blocked") return blockedResult(variant.block, { sampledPdp: pdp.url });
    if (variant.kind === "none") {
      return unscoredResult(
        "no-sample",
        `Couldn't check: no variant ID was found on ${pdp.url}, so there was nothing to build a cart link with. This check is left out of the score.`,
        "Expose variant IDs on product pages (for example the offer URL with ?variant= in Product JSON-LD) so agents can build cart links.",
        { sampledPdp: pdp.url },
      );
    }

    const permalink = new URL(`/cart/${variant.id}:1`, new URL(pdp.url).origin).toString();
    const evidence = { sampledPdp: pdp.url, variantId: variant.id, variantSource: variant.source, permalink };
    const probe = await probePermalink(ctx, permalink);
    switch (probe.kind) {
      case "blocked":
        return blockedResult(probe.block, evidence);
      case "handoff":
        return {
          passed: true,
          score: 100,
          detail: `GET ${permalink} redirected to a cart or checkout (HTTP ${probe.status} to ${probe.location}).`,
          evidence: { ...evidence, status: probe.status, location: probe.location },
        };
      case "elsewhere":
        return {
          passed: false,
          score: 0,
          detail: `GET ${permalink} redirected to ${probe.location} instead of a cart or checkout.`,
          evidence: { ...evidence, status: probe.status, location: probe.location },
          fixHint: FIX_HINT,
        };
      case "status":
        return {
          passed: false,
          score: 0,
          detail: `GET ${permalink} answered HTTP ${probe.status} instead of redirecting to a cart or checkout.`,
          evidence: { ...evidence, status: probe.status },
          fixHint: FIX_HINT,
        };
    }
  },
};
