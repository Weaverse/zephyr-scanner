import type { Env } from "./env.js";
import { cacheKeyForUrl } from "./cache-key.js";
import { checkAndIncrement } from "./rate-limit.js";
import { persistScan, scanStore, targetFor } from "./scan.js";
import { readScanCache, type StoredScan } from "./storage.js";
import { parseStoreHost } from "./target.js";

/** The 429 `error` values the website tells apart (apps/web/src/lib/scan-client.ts). */
export const STORE_THROTTLED = "scan rate-limited for this URL";
export const VISITOR_THROTTLED = "rate limit exceeded";

export type ScanRequestOutcome =
  | { kind: "ok"; scan: StoredScan }
  | { kind: "missing-url" }
  | { kind: "invalid-url" }
  | { kind: "rate-limited"; error: string; retryAfterSeconds: number | undefined };

/**
 * A scan as GET /scan and the MCP scan_store tool serve it: a scan of the
 * store from the last hour unless `fresh`, otherwise a new scan within the
 * per-IP and per-store limits (cache hits are free). The request's IP is the
 * caller's, so both paths share each caller's quota.
 */
export async function requestScan(
  env: Env,
  req: Request,
  raw: string | undefined,
  fresh: boolean,
): Promise<ScanRequestOutcome> {
  if (!raw) return { kind: "missing-url" };

  // Only plausible public store hostnames are scanned, so junk such as
  // `allbirds.com&quot` is rejected before any request or record is made.
  const host = parseStoreHost(raw);
  if (!host) return { kind: "invalid-url" };
  const target = targetFor(host);

  if (!fresh) {
    const cached = await readScanCache(env, await cacheKeyForUrl(target.toString()));
    if (cached) return { kind: "ok", scan: { ...cached, meta: { ...cached.meta, cached: true } } };
  }

  // Cache hits are free. Internal HTTP callers such as the seed script can
  // use X-Agent-Ready-Internal; nightly rescans call scanStore directly.
  const limit = await checkAndIncrement(env, req, target.toString());
  if (!limit.allowed) {
    return {
      kind: "rate-limited",
      error: limit.reason === "url-throttled" ? STORE_THROTTLED : VISITOR_THROTTLED,
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

  const scan = await scanStore(host);
  await persistScan(env, scan);
  return { kind: "ok", scan };
}
