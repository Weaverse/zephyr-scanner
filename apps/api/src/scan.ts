import { METHODOLOGY_VERSION, allChecks, runAll, type CheckContext } from "@agent-ready/checks";
import { scoreResults } from "@agent-ready/scoring";
import { cacheKeyForUrl, nanoid12 } from "./cache-key.js";
import {
  API_VERSION,
  CHECKS_TOTAL,
  LIMITED_COVERAGE_THRESHOLD,
  SCAN_CACHE_TTL_SECONDS,
  USER_AGENT,
  type Env,
} from "./env.js";
import {
  writeReportToR2,
  writeScanById,
  writeScanCache,
  writeScanRow,
  type StoredScan,
} from "./storage.js";

/** The scan target for a validated hostname (always the https origin). */
export function targetFor(host: string): URL {
  return new URL(`https://${host}/`);
}

/**
 * Check context for a live scan. Every request carries the scanner's user
 * agent. No edge-cache hint: Cloudflare's cache key ignores Accept, so a
 * cached HTML homepage could answer the Markdown probe, and a Rescan should
 * see the store as it is now. `runAll` dedupes requests within a scan.
 */
export function scanContext(target: URL, deadline?: AbortSignal): CheckContext {
  return {
    url: target.toString(),
    origin: target.origin,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set("User-Agent", USER_AGENT);
      let signal = init?.signal;
      if (deadline) {
        deadline.throwIfAborted();
        // Scheduled scans have one slot, including retries. Leave a gap between store requests.
        await new Promise((resolve) => setTimeout(resolve, 250));
        signal = signal ? AbortSignal.any([signal, deadline]) : deadline;
        signal.throwIfAborted();
      }
      return fetch(input, { ...init, headers, signal });
    }) as typeof fetch,
  };
}

export async function scanStore(host: string, deadline?: AbortSignal): Promise<StoredScan> {
  const target = targetFor(host);
  const startedAt = Date.now();
  const results = await runAll(scanContext(target, deadline), deadline ? { concurrency: 1 } : {});
  // A cron time budget is not a store signal. Never publish a score from a truncated scan.
  deadline?.throwIfAborted();
  const score = scoreResults(results);
  const checksCovered = allChecks.length;
  const limitedCoverage = checksCovered < LIMITED_COVERAGE_THRESHOLD;

  return {
    id: nanoid12(),
    target: target.toString(),
    scannedAt: new Date().toISOString(),
    meta: {
      apiVersion: API_VERSION,
      methodology: METHODOLOGY_VERSION,
      checksCovered,
      checksTotal: CHECKS_TOTAL,
      limitedCoverage,
      cached: false,
      durationMs: Date.now() - startedAt,
      ...(limitedCoverage
        ? {
            disclaimer: `Scanner is in early development. Score reflects ${checksCovered} of ${CHECKS_TOTAL} planned checks.`,
          }
        : {}),
    },
    score,
    results,
  };
}

/**
 * Store a scan: KV (1h cache by URL, plus by id), the R2 archive, and a D1
 * row for the leaderboard, badge and OG image. An incomplete scan (most of
 * the weight couldn't be checked) is kept but not ranked, so a rate-limited
 * rescan never replaces a complete result. Failures are non-fatal.
 */
export async function persistScan(env: Env, scan: StoredScan): Promise<void> {
  const cacheKey = await cacheKeyForUrl(scan.target);
  await Promise.all([
    writeScanCache(env, cacheKey, scan, SCAN_CACHE_TTL_SECONDS),
    writeScanById(env, scan, SCAN_CACHE_TTL_SECONDS),
    writeReportToR2(env, scan).catch(() => undefined),
    scan.score.incomplete ? undefined : writeScanRow(env, scan).catch(() => undefined),
  ]);
}
