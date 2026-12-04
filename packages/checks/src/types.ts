export type CheckCategory =
  | "discoverability"
  | "content"
  | "commerce"
  | "product-data"
  | "checkout";

/** `info` checks report emerging protocols; they never count toward the score. */
export type CheckSeverity = "critical" | "important" | "nice-to-have" | "info";

/**
 * Why a check could not be evaluated. Unscored results are left out of every
 * total, so a store is never marked down for something the scanner could not
 * see.
 *
 * - `rate-limited`: the store answered HTTP 429 (or 503 with Retry-After).
 * - `blocked`: HTTP 401/403 or a bot challenge page.
 * - `unreachable`: the request failed or timed out.
 * - `no-sample`: nothing to test with (for example no product variant).
 * - `runtime-only`: the signal only exists after the page's JavaScript runs.
 * - `password`: the Shopify store behind the storefront (at the UCP profile's
 *   permalink endpoint, on another origin) shows a storefront password page.
 *   Shopify Catalog eligibility counts that password, once; checks that only
 *   reach that page are left out.
 * - `error`: the check itself threw.
 */
export type UnscoredReason =
  | "rate-limited"
  | "blocked"
  | "unreachable"
  | "no-sample"
  | "runtime-only"
  | "password"
  | "error";

export interface CheckResult {
  id: string;
  name: string;
  category: CheckCategory;
  severity: CheckSeverity;
  passed: boolean;
  score: number; // 0-100 for this check (0 when unscored)
  detail: string;
  evidence?: unknown;
  fixHint?: string;
  /** Set when the scanner couldn't evaluate the check. Unscored results don't count. */
  unscored?: UnscoredReason;
  durationMs: number;
}

/** What a check's `run` returns; `runCheck` stamps the rest. */
export type CheckOutcome = Omit<CheckResult, "id" | "name" | "category" | "severity" | "durationMs">;

export interface CheckContext {
  url: string;
  origin: string;
  fetch: typeof fetch;
}

export interface Check {
  id: string;
  name: string;
  category: CheckCategory;
  severity: CheckSeverity;
  run(ctx: CheckContext): Promise<CheckOutcome>;
}
