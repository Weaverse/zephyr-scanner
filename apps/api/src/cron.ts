/**
 * Daily cron.
 *
 * 1. Leaderboard rescans. Result pages show stored scans and never scan, so
 *    the daily cron is what keeps the leaderboard fresh: every ranked domain
 *    is rescanned once a day, least recently scanned first, two stores at a
 *    time, and stored like any other scan.
 * 2. Change detection. Fetches the zephyr-alerts mailing list from
 *    marketing.weaverse.io, reuses (or runs) a scan per subscribed domain,
 *    diffs against the scan_history table, and POSTs a
 *    `zephyr_score_changed` event when something material shifted.
 *    marketing-tools fires the alert email via Resend.
 *
 * "Material" = overall score moved ≥ 5 points OR a critical check flipped
 * pass↔fail. Below that threshold, we silently update scan_history and
 * move on — no email noise. A scan that couldn't evaluate a critical check
 * (rate-limited, blocked) is inconclusive: no alert, history unchanged. After
 * SCORING_REVISION changes, each domain's next conclusive scan re-baselines
 * its history without an alert.
 */
import type { CheckResult } from "@zephyr/checks";
import type { ScanScore } from "@zephyr/scoring";
import { listZephyrSubscribers, postZephyrEvent } from "./marketing.js";
import type { Env } from "./env.js";
import { persistScan, scanStore } from "./scan.js";
import { domainsForRescan, type StoredScan } from "./storage.js";
import { parseStoreHost } from "./target.js";

const SCORE_DELTA_THRESHOLD = 5;
const CONCURRENCY = 2;
const RESCAN_LIMIT = 100;

/**
 * Bump when scores change meaning. A domain's alert history is re-baselined,
 * without an email, on its first conclusive scan under a new revision, so no
 * subscriber hears about a change in the scanner rather than in their store.
 * The revision is kept per domain in KV: a store whose scan is inconclusive
 * or fails on the first run keeps its protection until its next conclusive
 * scan.
 */
export const SCORING_REVISION = "2026-12-stop-false-failures";

function revisionKey(domain: string): string {
  return `cron:scoring-revision:${domain}`;
}

interface HistoryRow {
  last_overall: number;
  last_grade: string;
  last_critical_passed: number;
}

interface Diff {
  before: { overall: number; grade: string };
  after: { overall: number; grade: string };
  flippedChecks: string[];
  direction: "regression" | "improvement" | "flip";
}

async function readHistory(env: Env, domain: string): Promise<HistoryRow | null> {
  if (!env.DB) return null;
  return env.DB.prepare(
    `SELECT last_overall, last_grade, last_critical_passed
       FROM scan_history WHERE domain = ?`,
  )
    .bind(domain)
    .first<HistoryRow>();
}

async function writeHistory(
  env: Env,
  domain: string,
  score: ScanScore,
  criticalPassed: number,
): Promise<void> {
  if (!env.DB) return;
  await env.DB.prepare(
    `INSERT INTO scan_history (domain, last_overall, last_grade, last_critical_passed, last_scanned_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(domain) DO UPDATE SET
       last_overall = excluded.last_overall,
       last_grade = excluded.last_grade,
       last_critical_passed = excluded.last_critical_passed,
       last_scanned_at = excluded.last_scanned_at`,
  )
    .bind(domain, score.overall, score.grade, criticalPassed, new Date().toISOString())
    .run();
}

function criticalPassedCount(results: CheckResult[]): number {
  return results.filter((r) => r.severity === "critical" && r.passed).length;
}

function flippedCriticalChecks(
  prevPassed: number,
  results: CheckResult[],
): { names: string[]; direction: "regression" | "improvement" | null } {
  const currPassed = criticalPassedCount(results);
  if (currPassed === prevPassed) return { names: [], direction: null };
  // We don't store the *which* — just the count — so we can't surface which
  // individual check flipped vs only the magnitude. Surface the critical
  // check names that are currently failing so the alert email is still
  // useful. Future revision can persist per-check pass/fail.
  const failingCritical = results
    .filter((r) => r.severity === "critical" && !r.passed)
    .map((r) => r.name);
  return {
    names: failingCritical,
    direction: currPassed < prevPassed ? "regression" : "improvement",
  };
}

function computeDiff(
  history: HistoryRow,
  score: ScanScore,
  results: CheckResult[],
): Diff | null {
  const delta = score.overall - history.last_overall;
  const flip = flippedCriticalChecks(history.last_critical_passed, results);
  const flipDirection = flip.direction;
  const hasScoreShift = Math.abs(delta) >= SCORE_DELTA_THRESHOLD;
  if (!hasScoreShift && flip.names.length === 0) return null;

  const direction: Diff["direction"] = hasScoreShift
    ? delta < 0
      ? "regression"
      : "improvement"
    : flipDirection === "improvement"
      ? "improvement"
      : "flip";

  return {
    before: { overall: history.last_overall, grade: history.last_grade },
    after: { overall: score.overall, grade: score.grade },
    flippedChecks: flip.names,
    direction,
  };
}

/** Rescan a domain and store the result; null when the scan itself threw. */
async function rescan(env: Env, domain: string): Promise<StoredScan | null> {
  try {
    const scan = await scanStore(domain);
    await persistScan(env, scan);
    return scan;
  } catch (e) {
    console.error(`[cron] rescan failed for ${domain}:`, (e as Error).message);
    return null;
  }
}

async function inChunks<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

/** Rescan the leaderboard. Returns the fresh scans by domain for reuse. */
export async function rescanLeaderboard(env: Env): Promise<Map<string, StoredScan>> {
  const domains = await domainsForRescan(env, RESCAN_LIMIT);
  const scans = new Map<string, StoredScan>();
  await inChunks(domains, CONCURRENCY, async (domain) => {
    const scan = await rescan(env, domain);
    if (scan) scans.set(domain, scan);
  });
  console.log(`[cron] rescanned ${scans.size} of ${domains.length} leaderboard domains`);
  return scans;
}

type Outcome = "alerted" | "quiet" | "first-scan" | "rebaselined" | "inconclusive" | "error";

async function processOne(
  env: Env,
  email: string,
  domain: string,
  fresh: Map<string, StoredScan>,
): Promise<{ status: Outcome; detail?: string }> {
  const host = parseStoreHost(domain);
  if (!host) return { status: "error", detail: "invalid domain" };

  const scan = fresh.get(host) ?? (await rescan(env, host));
  if (!scan) return { status: "error", detail: "scan failed" };
  fresh.set(host, scan);

  const results = scan.results as CheckResult[];
  const score = scan.score as ScanScore;
  if (score.incomplete || results.some((r) => r.severity === "critical" && r.unscored)) {
    return { status: "inconclusive" };
  }
  const critPassed = criticalPassedCount(results);

  const history = await readHistory(env, host);
  // Without KV (local dev) there is nowhere to keep revisions: compare as usual.
  const revision = env.SCANS ? await env.SCANS.get(revisionKey(host)) : SCORING_REVISION;
  await writeHistory(env, host, score, critPassed);
  if (revision !== SCORING_REVISION) await env.SCANS?.put(revisionKey(host), SCORING_REVISION);

  if (!history) {
    // First time we've scanned this domain via the cron — record baseline,
    // don't alert (the subscriber just got the welcome email with the
    // current score; we'd be duplicating).
    return { status: "first-scan" };
  }
  // History scored under an older revision isn't comparable: replace it quietly.
  if (revision !== SCORING_REVISION) return { status: "rebaselined" };

  const diff = computeDiff(history, score, results);
  if (!diff) return { status: "quiet" };

  try {
    await postZephyrEvent(env, {
      email,
      eventName: "zephyr_score_changed",
      properties: {
        domain: host,
        beforeScore: String(diff.before.overall),
        beforeGrade: diff.before.grade,
        afterScore: String(diff.after.overall),
        afterGrade: diff.after.grade,
        direction: diff.direction,
        flippedChecks: JSON.stringify(diff.flippedChecks),
      },
    });
    return { status: "alerted" };
  } catch (e) {
    return { status: "error", detail: `event post failed: ${(e as Error).message}` };
  }
}

/** Change detection for alert subscribers. Exported for manual invocation. */
export async function runChangeDetection(
  env: Env,
  fresh: Map<string, StoredScan> = new Map(),
): Promise<{
  total: number;
  alerted: number;
  quiet: number;
  firstScan: number;
  rebaselined: number;
  inconclusive: number;
  errors: number;
}> {
  const summary = { total: 0, alerted: 0, quiet: 0, firstScan: 0, rebaselined: 0, inconclusive: 0, errors: 0 };

  let subscribers: Array<{ email: string; shopDomain: string }> = [];
  try {
    subscribers = await listZephyrSubscribers(env);
  } catch (e) {
    console.error("[cron] failed to fetch subscribers:", (e as Error).message);
    return summary;
  }
  summary.total = subscribers.length;
  console.log(`[cron] processing ${subscribers.length} subscribers`);

  await inChunks(subscribers, CONCURRENCY, async (s) => {
    const r = await processOne(env, s.email, s.shopDomain.toLowerCase(), fresh);
    if (r.status === "alerted") summary.alerted++;
    else if (r.status === "quiet") summary.quiet++;
    else if (r.status === "first-scan") summary.firstScan++;
    else if (r.status === "rebaselined") summary.rebaselined++;
    else if (r.status === "inconclusive") summary.inconclusive++;
    else summary.errors++;
  });

  console.log(`[cron] done`, summary);
  return summary;
}

/** Everything the daily cron trigger runs. */
export async function runDailyJobs(env: Env): Promise<void> {
  const fresh = await rescanLeaderboard(env);
  await runChangeDetection(env, fresh);
}
