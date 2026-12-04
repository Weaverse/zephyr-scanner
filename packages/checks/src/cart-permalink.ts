import type { Check } from "./types.js";
import { blockedResult, unscoredResult } from "./util/http.js";
import {
  catalogPasswordHost,
  describeProbe,
  landsOnPassword,
  leadsToPasswordPage,
  permalinkFor,
  probePermalink,
  storefrontPassword,
  type PermalinkProbe,
} from "./util/permalink.js";
import { loadUcp } from "./util/ucp.js";
import { sampleVariant } from "./util/variant.js";

const LEGACY_HINT =
  "Support Shopify cart permalinks (/cart/{variant_id}:{quantity}) on your storefront domain so an agent can hand a ready-made cart to checkout.";
const PASSWORD_HINT =
  "The cart handoff lands on your store's password page. Remove the storefront password so agents' carts reach checkout.";
const PASSWORD_BEHIND_HINT =
  "Remove the storefront password from the Shopify store behind your permalinks so agents' carts reach checkout. The password counts once, under Shopify Catalog eligibility.";

interface Attempt {
  via: "ucp" | "cart";
  url: string;
  probe: PermalinkProbe;
}

function attemptEvidence(a: Attempt) {
  return {
    via: a.via,
    url: a.url,
    outcome: a.probe.kind,
    ...(a.probe.kind === "blocked" ? { status: a.probe.block.status } : { status: a.probe.status }),
    ...(a.probe.kind === "handoff" || a.probe.kind === "elsewhere" ? { location: a.probe.location } : {}),
  };
}

/**
 * Agents hand a cart to checkout with a permalink. Shopify implements UCP's
 * dev.ucp.shopping.permalink as `{config.endpoint}/{variant_id}:{qty}`
 * (https://shopify.dev/docs/agents/carts-and-checkout/permalinks); the
 * `/cart/{variant_id}:{qty}` form is the legacy fallback. Replaces the old
 * GET /checkout probe: an empty-cart checkout URL is not an agent path.
 */
export const cartPermalinkCheck: Check = {
  id: "cart-permalink",
  name: "Cart permalink hands off to checkout",
  category: "checkout",
  severity: "important",
  async run(ctx) {
    const variant = await sampleVariant(ctx);
    if (variant.kind === "blocked") return blockedResult(variant.block);
    if (variant.kind === "none") {
      return unscoredResult(
        "no-sample",
        `Couldn't check: ${variant.detail}, so there was nothing to build a cart link with. This check is left out of the score.`,
        "List your products in /sitemap.xml and expose variant IDs on product pages (for example the offer URL with ?variant= in Product JSON-LD) so agents can build cart links.",
        variant.pdpUrl ? { sampledPdp: variant.pdpUrl } : undefined,
      );
    }

    const ucp = await loadUcp(ctx);
    const endpoint = ucp.kind === "ok" ? ucp.profile.permalinkEndpoint : undefined;
    const attempts: Attempt[] = [];
    if (endpoint) {
      const url = permalinkFor(endpoint, variant.id);
      attempts.push({ via: "ucp", url, probe: await probePermalink(ctx, url) });
    }
    if (attempts[0]?.probe.kind !== "handoff") {
      const url = new URL(`/cart/${variant.id}:1`, new URL(variant.pdpUrl).origin).toString();
      attempts.push({ via: "cart", url, probe: await probePermalink(ctx, url) });
    }

    const evidence = {
      sampledPdp: variant.pdpUrl,
      variantId: variant.id,
      variantSource: variant.source,
      permalinkEndpoint: endpoint ?? null,
      attempts: attempts.map(attemptEvidence),
    };
    const winner = attempts.find((a) => a.probe.kind === "handoff");

    if (winner?.via === "ucp") {
      return {
        passed: true,
        score: 100,
        detail: `GET ${winner.url} (the permalink endpoint in the UCP profile) ${describeProbe(winner.probe)}.`,
        evidence,
      };
    }
    const ucpAttempt = attempts.find((a) => a.via === "ucp");
    if (winner && ucpAttempt?.probe.kind === "blocked") {
      // /cart works and the advertised endpoint couldn't be checked: don't
      // blame the endpoint for the store's rate limit or bot protection.
      return {
        passed: true,
        score: 90,
        detail: `GET ${winner.url} ${describeProbe(winner.probe)}. The UCP permalink ${ucpAttempt.url} ${describeProbe(ucpAttempt.probe)}.`,
        evidence,
      };
    }
    // Nor for the password page of the Shopify store at the endpoint, when
    // /buy leads there: Shopify Catalog eligibility counts that password, once.
    // Any other /buy failure keeps its penalty.
    const counted = ucpAttempt ? await catalogPasswordHost(ctx, endpoint) : null;
    const passwordHost = counted && ucpAttempt && leadsToPasswordPage(ucpAttempt.probe, counted) ? counted : null;
    if (winner && ucpAttempt && passwordHost) {
      return {
        passed: true,
        score: 90,
        detail: `GET ${winner.url} ${describeProbe(winner.probe)}. The UCP permalink ${ucpAttempt.url} couldn't be checked, because ${passwordHost} shows a storefront password page.`,
        evidence: { ...evidence, passwordAt: passwordHost },
        fixHint: PASSWORD_BEHIND_HINT,
      };
    }
    if (winner) {
      return ucpAttempt
        ? {
            passed: true,
            score: 60,
            detail: `The UCP permalink ${ucpAttempt.url} ${describeProbe(ucpAttempt.probe)}, but ${winner.url} ${describeProbe(winner.probe)}.`,
            evidence,
            fixHint: landsOnPassword(ucpAttempt.probe)
              ? PASSWORD_HINT
              : `Make the permalink endpoint in your UCP profile (${endpoint}) redirect {variant_id}:{quantity} links to checkout, as /cart permalinks already do.`,
          }
        : ucp.kind === "blocked"
          ? {
              passed: true,
              score: 90,
              detail: `GET ${winner.url} ${describeProbe(winner.probe)}. The UCP profile couldn't be read, so its permalink endpoint wasn't tried.`,
              evidence,
            }
          : {
              passed: true,
              score: 90,
              detail: `GET ${winner.url} ${describeProbe(winner.probe)}. No UCP permalink endpoint was found, so the Shopify /cart permalink was used.`,
              evidence,
              fixHint:
                "Advertise dev.ucp.shopping.permalink in your UCP profile so agents know where to send carts.",
            };
    }

    // Nothing handed off. The advertised endpoint decides (a headless store
    // may serve only its /buy endpoint), or /cart when none is advertised: if
    // that request was blocked, the store's own answer is unknown. So is the
    // endpoint itself when the profile couldn't be read.
    if (ucp.kind === "blocked") return blockedResult(ucp.block, evidence);
    const decisive = (ucpAttempt ?? attempts[0])!;
    if (decisive.probe.kind === "blocked") return blockedResult(decisive.probe.block, evidence);
    // /buy leads to the password page of the endpoint's store, which Shopify
    // Catalog eligibility counts: the endpoint can't be judged here.
    if (passwordHost) {
      return unscoredResult(
        "password",
        `Couldn't check: GET ${decisive.url} ${describeProbe(decisive.probe)}, and ${passwordHost} shows a storefront password page. This check is left out of the score.`,
        PASSWORD_BEHIND_HINT,
        { ...evidence, passwordAt: passwordHost },
      );
    }
    const details = attempts.map((a) => `GET ${a.url} ${describeProbe(a.probe)}`).join("; ");
    const behindPassword =
      attempts.some((a) => landsOnPassword(a.probe)) ||
      (endpoint !== undefined && (await storefrontPassword(ctx, new URL(endpoint).origin)).state === "password");
    return {
      passed: false,
      score: 0,
      detail: `${details}.${behindPassword ? " The store behind it shows a password page." : ""}`,
      evidence,
      fixHint: behindPassword ? PASSWORD_HINT : LEGACY_HINT,
    };
  },
};
