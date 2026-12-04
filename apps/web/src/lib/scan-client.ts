import { API_BASE } from "./api";

// Scans run in the visitor's browser, so the API limits each visitor by their
// own IP. A scan requested by the Pages Function would reach the API from
// Cloudflare's shared Workers address, and every visitor would share one
// quota. Result pages only read stored scans.

/** The API's 429 `error` values (apps/api/src/index.ts). */
const STORE_THROTTLED = "scan rate-limited for this URL";
const VISITOR_THROTTLED = "rate limit exceeded";

/** Set by the homepage form so the result page it opens starts the scan. */
const AUTO_SCAN_KEY = "agent-ready:auto-scan";

/** A store's hostname from a domain or URL. The API checks it again. */
export function storeHost(input: unknown): string | null {
  if (typeof input !== "string" || input.trim() === "") return null;
  const raw = input.trim().toLowerCase();
  let host: string;
  try {
    host = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/\.$/, "");
  } catch {
    return null;
  }
  return host.length <= 253 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

export type ScanOutcome =
  | { kind: "done"; overall?: number; grade?: string }
  | { kind: "store-throttled"; retryAfterSeconds: number | null }
  | { kind: "visitor-throttled"; retryAfterSeconds: number | null }
  | { kind: "failed" };

/**
 * Asks the API to scan `domain`. `fresh` is the Re-scan button: it skips the
 * API's one-hour cache. The API stores the scan before it answers, so after
 * "done" the result page shows it.
 */
export async function runScan(
  domain: string,
  opts: { fresh: boolean; signal?: AbortSignal },
): Promise<ScanOutcome> {
  const params = new URLSearchParams({ url: domain });
  if (opts.fresh) params.set("fresh", "true");
  try {
    const res = await fetch(`${API_BASE}/scan?${params.toString()}`, { signal: opts.signal });
    if (res.status === 429) {
      const body = (await res.json().catch(() => null)) as { error?: unknown; retryAfter?: unknown } | null;
      // Browsers hide Retry-After from cross-origin scripts unless the API
      // exposes it, so the body's retryAfter (the same value) is the fallback.
      const retryAfterSeconds = seconds(res.headers.get("Retry-After")) ?? seconds(body?.retryAfter);
      if (body?.error === STORE_THROTTLED) return { kind: "store-throttled", retryAfterSeconds };
      if (body?.error === VISITOR_THROTTLED) return { kind: "visitor-throttled", retryAfterSeconds };
      return { kind: "failed" };
    }
    if (!res.ok) return { kind: "failed" };
    const scan = (await res.json()) as { score?: { overall?: unknown; grade?: unknown } };
    if (!scan.score) return { kind: "failed" };
    const { overall, grade } = scan.score;
    return {
      kind: "done",
      ...(typeof overall === "number" ? { overall } : {}),
      ...(typeof grade === "string" ? { grade } : {}),
    };
  } catch {
    return { kind: "failed" };
  }
}

function seconds(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : null;
}

/** What to tell the visitor when a scan didn't produce a result. */
export function scanMessage(outcome: Exclude<ScanOutcome, { kind: "done" }>): string {
  switch (outcome.kind) {
    case "store-throttled":
      return `This store was scanned in the last 5 minutes. ${tryAgainIn(outcome.retryAfterSeconds)}`;
    case "visitor-throttled":
      return `You've run too many scans this hour. ${tryAgainIn(outcome.retryAfterSeconds)}`;
    case "failed":
      return "The scan didn't finish. Please try again.";
  }
}

function tryAgainIn(seconds: number | null): string {
  if (seconds === null) return "Try again later.";
  if (seconds < 60) return `Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
  const minutes = Math.ceil(seconds / 60);
  return `Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/** The homepage form calls this before it opens the store's result page. */
export function requestAutoScan(domain: string): void {
  try {
    sessionStorage.setItem(AUTO_SCAN_KEY, domain);
  } catch {
    // Storage is blocked: the result page shows its Scan now button instead.
  }
}

/**
 * Whether the result page should start a scan as it loads: only when the
 * homepage form just opened it and the store has no stored scan. A plain
 * visit (a shared link, a crawler) never starts one. The request is used once.
 */
export function autoScanOnLoad(domain: string, noStoredScan: boolean): boolean {
  try {
    const requested = sessionStorage.getItem(AUTO_SCAN_KEY);
    sessionStorage.removeItem(AUTO_SCAN_KEY);
    return noStoredScan && requested === domain;
  } catch {
    return false;
  }
}
