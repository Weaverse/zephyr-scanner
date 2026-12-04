import type { Env } from "./env.js";
import { listAgentReadySubscribers } from "./marketing.js";
import { persistScan, scanStore } from "./scan.js";
import { domainsForRescan, readScanById, type StoredScan } from "./storage.js";
import { parseStoreHost } from "./target.js";

const SLOT_MS = 5 * 60_000;
const SLOTS_PER_PASS = 18;
const MAX_BATCH = 6;
const DAY_SECONDS = 86_400;
const HOUR_MS = 3_600_000;

function night(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

function planKey(time: number): string {
  return `cron:plan:${night(time)}`;
}

function attemptKey(host: string): string {
  return `cron:last-attempt:${host}`;
}

function resultKey(time: number, host: string): string {
  return `cron:result:${night(time)}:${host}`;
}

interface NightResult {
  scanId: string | null;
  retryAfter: number | null;
}

// Hidden-only domains must not be reintroduced by a subscription or a plan made before they were hidden.
async function isHidden(db: D1Database, host: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT hidden FROM scans WHERE domain = ? ORDER BY hidden LIMIT 1")
    .bind(host)
    .first<{ hidden: number }>();
  return row?.hidden === 1;
}

/** Freeze tonight's order before anyone scans. One slot never selects from another slot's changing KV state. */
export async function planRescans(env: Env, time: number): Promise<void> {
  if (!env.SCANS || !env.DB) throw new Error("Nightly rescans require SCANS and DB");
  if (await env.SCANS.get(planKey(time))) return;
  // Consider all visible hosts (including v1-only) before applying nightly capacity.
  const visible = new Set(await domainsForRescan(env, 2 ** 31 - 1));
  const hosts = new Set(visible);
  try {
    const subscribers = await listAgentReadySubscribers(env);
    const { results } = await env.DB.prepare(
      "SELECT domain FROM scans GROUP BY domain HAVING MIN(hidden) = 1",
    ).all<{ domain: string }>();
    const hidden = new Set(results.map((r) => r.domain));
    for (const subscriber of subscribers) {
      const host = parseStoreHost(subscriber.shopDomain);
      if (host && !hidden.has(host)) hosts.add(host);
    }
  } catch (e) {
    console.error(
      "[cron] subscriber roster unavailable; planning visible stores:",
      (e as Error).message,
    );
  }
  const candidates = [...hosts];
  const last = new Map<string, number>();
  for (let i = 0; i < candidates.length; i += 100) {
    const batch = candidates.slice(i, i + 100);
    const timestamps = await env.SCANS.get(batch.map(attemptKey), "text");
    for (const host of batch) last.set(host, Number(timestamps.get(attemptKey(host)) ?? 0));
  }
  // Stable ties keep the D1 order (oldest complete scan first); failures still consume a turn.
  candidates.sort((a, b) => last.get(a)! - last.get(b)!);
  const capacity = SLOTS_PER_PASS * MAX_BATCH;
  // Reserve visible stores' nightly turns before using spare capacity for subscriber-only hosts.
  const selected = new Set(candidates.filter((host) => visible.has(host)).slice(0, capacity));
  for (const host of candidates) {
    if (selected.size === capacity) break;
    selected.add(host);
  }
  const plan = candidates.filter((host) => selected.has(host));
  if (plan.length < candidates.length)
    console.warn(`[cron] ${candidates.length - plan.length} hosts deferred to another night`);
  await env.SCANS.put(planKey(time), JSON.stringify(plan), { expirationTtl: DAY_SECONDS });
}

async function attempt(env: Env, host: string, time: number, retry: boolean): Promise<void> {
  const kv = env.SCANS!;
  if (Number(await kv.get(attemptKey(host))) >= time || (await isHidden(env.DB!, host))) return;
  if (retry) {
    const first = await kv.get<NightResult>(resultKey(time, host), "json");
    if (!first?.retryAfter || Date.now() < first.retryAfter) return;
  }
  // Reserve before network I/O; separate keys avoid a second write to the same KV key in one second.
  const stopBy = time + SLOT_MS - 10_000;
  if (Date.now() >= stopBy) return;
  await kv.put(attemptKey(host), String(Date.now()), { expirationTtl: 7 * DAY_SECONDS });
  const remaining = stopBy - Date.now();
  if (remaining <= 0) return;
  const deadline = AbortSignal.timeout(Math.min(40_000, remaining));
  let scanId: string | null = null;
  let incomplete = false;
  try {
    const scan = await scanStore(host, deadline);
    incomplete = Boolean(scan.score.incomplete);
    await persistScan(env, scan);
    scanId = scan.id;
  } catch (e) {
    incomplete ||= deadline.aborted;
    console.error(`[cron] rescan failed for ${host}:`, (e as Error).message);
  }
  const result: NightResult = {
    scanId,
    retryAfter: !retry && incomplete ? Date.now() + HOUR_MS : null,
  };
  await kv.put(resultKey(time, host), JSON.stringify(result), { expirationTtl: DAY_SECONDS });
}

/** 02:00–03:25 UTC first pass; 03:30–04:55 the same slots revisit only incomplete attempts. */
export async function runRescanSlot(env: Env, time: number): Promise<void> {
  if (!env.SCANS || !env.DB) throw new Error("Nightly rescans require SCANS and DB");
  const start = Date.parse(`${night(time)}T02:00:00Z`);
  const slot = (time - start) / SLOT_MS;
  if (
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= 2 * SLOTS_PER_PASS ||
    Date.now() < time ||
    Date.now() >= time + SLOT_MS
  )
    return;
  const plan = await env.SCANS.get<string[]>(planKey(time), "json");
  if (!plan) throw new Error(`Missing nightly rescan plan for ${night(time)}`);
  const index = slot % SLOTS_PER_PASS;
  const offset = (i: number) => Math.ceil((i * plan.length) / SLOTS_PER_PASS);
  let failed = false;
  for (const host of plan.slice(offset(index), offset(index + 1))) {
    try {
      await attempt(env, host, time, slot >= SLOTS_PER_PASS);
    } catch (e) {
      failed = true;
      console.error(`[cron] could not track attempt for ${host}:`, (e as Error).message);
    }
  }
  if (failed) throw new Error("Could not track every attempt in this rescan slot");
}

/** Neither a visitor's scan nor yesterday's complete D1 row is a substitute for tonight's attempt. */
export async function readNightScan(
  env: Env,
  host: string,
  time: number,
): Promise<StoredScan | null> {
  const result = await env.SCANS?.get<NightResult>(resultKey(time, host), "json");
  return result?.scanId ? readScanById(env, result.scanId) : null;
}
