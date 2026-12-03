import type { CheckContext, CheckOutcome } from "../types.js";
import { blockOf, blockedResult, fetchText, unscoredResult } from "./http.js";
import { passwordPageBehind } from "./permalink.js";

/** Result of an information-only check: never scored, shown as found or not. */
export function infoResult(found: boolean, detail: string, evidence?: Record<string, unknown>): CheckOutcome {
  return { passed: found, score: found ? 100 : 0, detail, evidence };
}

function isJson(contentType: string): boolean {
  return contentType === "application/json" || contentType.endsWith("+json");
}

/**
 * Look for a JSON discovery document. Found means HTTP 200 with a JSON body
 * that parses to an object. With `passwordHint`, a request that ends on the
 * password page of the Shopify store behind the storefront is left out
 * ("Couldn't check") instead of reported as not found.
 */
export async function probeJsonDocument(
  ctx: Pick<CheckContext, "fetch" | "origin">,
  url: string,
  describe: { name: string; note: string; passwordHint?: string },
): Promise<CheckOutcome> {
  const res = await fetchText(ctx, url);
  const block = blockOf(res);
  if (block) return blockedResult(block, { url });
  const passwordHost = describe.passwordHint ? await passwordPageBehind(ctx, res.finalUrl) : null;
  if (passwordHost) {
    return unscoredResult(
      "password",
      `Couldn't check: ${url} redirected to the storefront password page of ${passwordHost}. This check is left out of the score.`,
      describe.passwordHint,
      { url, status: res.status, passwordAt: passwordHost },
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
