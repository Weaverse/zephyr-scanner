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
 * move on — no email noise. A scan in which the store rate-limited, blocked
 * or timed out a scored check is inconclusive: no alert, history unchanged.
 * Scores are compared only over the same scored checks under the same
 * SCORING_REVISION; otherwise the history is re-baselined without an alert.
 */
import type { CheckResult, UnscoredReason } from "@agent-ready/checks";
import { hasWeight, type ScanScore } from "@agent-ready/scoring";
import { listAgentReadySubscribers, postAgentReadyEvent } from "./marketing.js";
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
 */
export const SCORING_REVISION = "2026-12-scoring-v2.1";

/**
 * Unscored reasons that come and go with the store's rate limits, bot
 * protection or network. The score is renormalized without those checks, so
 * a scan with one says nothing about the store. Other reasons (nothing to
 * test with, a scanner error) persist between scans.
 */
const TRANSIENT_UNSCORED: ReadonlySet<UnscoredReason> = new Set(["rate-limited", "blocked", "unreachable"]);

/**
 * What a domain's alert history was scored over, kept in KV next to the D1
 * row: the scoring revision and the ids of the checks that counted. A store
 * whose scan is inconclusive or fails keeps the old baseline until its next
 * conclusive scan.
 */
interface Baseline {
  revision: string;
  scored: string[];
}

function baselineKey(domain: string): string {
  return `cron:alert-baseline:${domain}`;
}

async function readBaseline(env: Env, domain: string): Promise<Baseline | null> {
  const raw = await env.SCANS?.get(baselineKey(domain));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Baseline>;
    return typeof value.revision === "string" && Array.isArray(value.scored) ? (value as Baseline) : null;
  } catch {
    return null;
  }
}

function sameBaseline(a: Baseline | null, b: Baseline): boolean {
  return (
    a !== null &&
    a.revision === b.revision &&
    a.scored.length === b.scored.length &&
    a.scored.every((id, i) => id === b.scored[i])
  );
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
  const weighted = results.filter((r) => hasWeight(r.severity));
  // A check the store blocked this time was left out and the score
  // renormalized without it: keep the baseline for the next scan.
  if (score.incomplete || weighted.some((r) => r.unscored && TRANSIENT_UNSCORED.has(r.unscored))) {
    return { status: "inconclusive" };
  }
  const critPassed = criticalPassedCount(results);
  const current: Baseline = {
    revision: SCORING_REVISION,
    scored: weighted.filter((r) => !r.unscored).map((r) => r.id).sort(),
  };

  const history = await readHistory(env, host);
  // Without KV (local dev) there is nowhere to keep the baseline: compare as usual.
  const comparable = env.SCANS ? sameBaseline(await readBaseline(env, host), current) : true;
  await writeHistory(env, host, score, critPassed);
  if (!comparable) await env.SCANS?.put(baselineKey(host), JSON.stringify(current));

  if (!history) {
    // First time we've scanned this domain via the cron — record baseline,
    // don't alert (the subscriber just got the welcome email with the
    // current score; we'd be duplicating).
    return { status: "first-scan" };
  }
  // Scored under an older revision, or over a different set of checks (one
  // became testable or stopped being testable): not comparable, so replace
  // the history quietly.
  if (!comparable) return { status: "rebaselined" };

  const diff = computeDiff(history, score, results);
  if (!diff) return { status: "quiet" };

  try {
    await postAgentReadyEvent(env, {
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
    subscribers = await listAgentReadySubscribers(env);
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
