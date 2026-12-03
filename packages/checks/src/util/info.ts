import type { CheckContext, CheckOutcome } from "../types.js";
import { blockOf, blockedResult, fetchText, isPasswordPage, unscoredResult } from "./http.js";
import { catalogPasswordHost } from "./permalink.js";

/** Result of an information-only check: never scored, shown as found or not. */
export function infoResult(found: boolean, detail: string, evidence?: Record<string, unknown>): CheckOutcome {
  return { passed: found, score: found ? 100 : 0, detail, evidence };
}

function isJson(contentType: string): boolean {
  return contentType === "application/json" || contentType.endsWith("+json");
}

/**
 * Look for a JSON discovery document. Found means HTTP 200 with a JSON body
 * that parses to an object. With `password`, a request that ends on a
 * storefront password page is left out ("Couldn't check") instead of
 * reported as not found, when Shopify Catalog eligibility counts the password
 * of the store at `permalinkEndpoint` (see `catalogPasswordHost`).
 */
export async function probeJsonDocument(
  ctx: Pick<CheckContext, "fetch" | "origin">,
  url: string,
  describe: { name: string; note: string; password?: { hint: string; permalinkEndpoint?: string } },
): Promise<CheckOutcome> {
  const res = await fetchText(ctx, url);
  const block = blockOf(res);
  if (block) return blockedResult(block, { url });
  if (
    describe.password &&
    isPasswordPage(res.finalUrl) &&
    (await catalogPasswordHost(ctx, describe.password.permalinkEndpoint))
  ) {
    const host = new URL(res.finalUrl).host;
    return unscoredResult(
      "password",
      `Couldn't check: ${url} redirected to the storefront password page of ${host}. This check is left out of the score.`,
      describe.password.hint,
      { url, status: res.status, passwordAt: host },
    );
  }
  let found = false;
  if (res.status === 200 && (isJson(res.contentType) || /^\s*\{/.test(res.body))) {
    try {
      const parsed = JSON.parse(res.body) as unknown;
      found = parsed !== null && typeof parsed === "object";
    } catch {
      found = false;
    }
  }
  const detail = found
    ? `${describe.name} found at ${url}.`
    : `No ${describe.name} at ${url} (HTTP ${res.status}). ${describe.note}`;
  return infoResult(found, detail, { url, status: res.status });
}
