export * from "./types.js";
import { robotsCheck } from "./robots.js";
import { sitemapCheck } from "./sitemap.js";
import { agentsMdCheck } from "./agents-md.js";
import { productJsonLdCheck } from "./product-jsonld.js";
import { productVariantsCheck } from "./product-variants.js";
import { ogTwitterCheck } from "./og-twitter.js";
import { cartPermalinkCheck } from "./cart-permalink.js";
import { markdownNegoCheck } from "./markdown-nego.js";
import { ucpProfileCheck } from "./ucp-profile.js";
import { headlessWiringCheck } from "./headless-wiring.js";
import { catalogEligibilityCheck } from "./catalog-eligibility.js";
import { webmcpCheck } from "./webmcp.js";
import { mcpCardCheck } from "./mcp-card.js";
import { acpCheck } from "./acp.js";
import { hreflangCheck } from "./hreflang.js";
import { ardCheck } from "./ard.js";
import { agentSkillsCheck } from "./agent-skills.js";
import { ap2Check } from "./ap2.js";
import type { Check, CheckContext, CheckResult } from "./types.js";
import { createScanFetch, type ScanFetchOptions } from "./util/scan-fetch.js";

export { createScanFetch, type ScanFetchOptions } from "./util/scan-fetch.js";

/** Methodology version stamped on every scan; see /methodology on the website. */
export const METHODOLOGY_VERSION = "v2.1";

export const allChecks: Check[] = [
  // Scored
  ucpProfileCheck,
  headlessWiringCheck,
  catalogEligibilityCheck,
  webmcpCheck,
  productJsonLdCheck,
  productVariantsCheck,
  ogTwitterCheck,
  cartPermalinkCheck,
  robotsCheck,
  sitemapCheck,
  agentsMdCheck,
  markdownNegoCheck,
  // Emerging protocols: information only (severity "info", never scored)
  mcpCardCheck,
  acpCheck,
  ardCheck,
  agentSkillsCheck,
  ap2Check,
  hreflangCheck,
];

export async function runCheck(check: Check, ctx: CheckContext): Promise<CheckResult> {
  const start = Date.now();
  try {
    const partial = await check.run(ctx);
    return {
      id: check.id,
      name: check.name,
      category: check.category,
      severity: check.severity,
      durationMs: Date.now() - start,
      ...partial,
    };
  } catch (err) {
    // A crash in the scanner says nothing about the store: leave it unscored.
    return {
      id: check.id,
      name: check.name,
      category: check.category,
      severity: check.severity,
      passed: false,
      score: 0,
      unscored: "error",
      detail: `Couldn't check: the check hit an error (${(err as Error).message}). This check is left out of the score.`,
      durationMs: Date.now() - start,
    };
  }
}

/**
 * Run every check against one store. Checks share a per-scan fetch, so each
 * URL is requested once and the store sees a bounded number of requests.
 */
export async function runAll(
  ctx: CheckContext,
  options: ScanFetchOptions = {},
): Promise<CheckResult[]> {
  const shared = { ...ctx, fetch: createScanFetch(ctx.fetch, options) };
  return Promise.all(allChecks.map((c) => runCheck(c, shared)));
}
