/**
 * Per-scan fetch wrapper used by `runAll`.
 *
 * - Each GET/HEAD is sent once per scan and shared between checks (keyed by
 *   method, URL, redirect mode and Accept header).
 * - At most `concurrency` requests are in flight, so one scan never floods a
 *   store.
 * - A 429 starts a cooldown for the whole scan: its Retry-After (default 1s,
 *   capped at `maxRetryWaitMs`), during which no queued or new request is
 *   sent. Requests already in flight finish. The URL is then retried once; a
 *   longer Retry-After is not retried. Cooldowns add up to `maxCooldownMs`
 *   per scan at most, after which a 429 is no longer retried.
 * - Every request times out after `timeoutMs`.
 */
export interface ScanFetchOptions {
  concurrency?: number;
  timeoutMs?: number;
  maxRetryWaitMs?: number;
  /** Total time one scan may spend in 429 cooldowns. */
  maxCooldownMs?: number;
  /** Injected in tests to skip real waiting. */
  sleep?: (ms: number) => Promise<void>;
}

interface Snapshot {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ArrayBuffer | null;
  url: string;
  redirected: boolean;
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createLimiter(max: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return async function limit<T>(fn: () => Promise<T>): Promise<T> {
    if (active < max) active++;
    else await new Promise<void>((resolve) => queue.push(resolve)); // slot handed over on release
    try {
      return await fn();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  };
}

/** Milliseconds to wait before retrying a 429, or null when not worth retrying. */
export function retryDelayMs(retryAfter: string | null, maxWaitMs: number, now = Date.now()): number | null {
  if (!retryAfter) return Math.min(1000, maxWaitMs);
  const seconds = Number(retryAfter.trim());
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(retryAfter) - now;
  if (!Number.isFinite(ms)) return Math.min(1000, maxWaitMs);
  if (ms > maxWaitMs) return null;
  return Math.max(0, ms);
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

export function createScanFetch(base: typeof fetch, options: ScanFetchOptions = {}): typeof fetch {
  const concurrency = options.concurrency ?? 4;
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRetryWaitMs = options.maxRetryWaitMs ?? 3000;
  const maxCooldownMs = options.maxCooldownMs ?? 2 * maxRetryWaitMs;
  const sleep = options.sleep ?? defaultSleep;
  const limit = createLimiter(concurrency);
  const cache = new Map<string, Promise<Snapshot>>();

  // The store asked the scanner to slow down: hold every request that hasn't
  // been sent until the delay has passed.
  let cooldown: Promise<void> = Promise.resolve();
  let cooldownSpentMs = 0;

  /** Starts (or extends) the cooldown after a 429; false when it isn't worth waiting. */
  function coolDown(res: Response): boolean {
    const wait = retryDelayMs(res.headers.get("retry-after"), maxRetryWaitMs);
    if (wait === null || cooldownSpentMs + wait > maxCooldownMs) return false;
    cooldownSpentMs += wait;
    cooldown = Promise.all([cooldown, sleep(wait)]).then(() => undefined);
    return true;
  }

  async function cooldownOver(): Promise<void> {
    // Another 429 can extend the cooldown while we wait.
    let current: Promise<void>;
    do {
      current = cooldown;
      await current;
    } while (current !== cooldown);
  }

  async function send(url: string, init: RequestInit | undefined): Promise<Response> {
    const signal = init?.signal ?? AbortSignal.timeout(timeoutMs);
    return base(url, { ...init, signal });
  }

  async function load(url: string, init: RequestInit | undefined): Promise<Snapshot> {
    return limit(async () => {
      await cooldownOver();
      let res = await send(url, init);
      if (res.status === 429 && coolDown(res)) {
        await res.body?.cancel().catch(() => undefined);
        await cooldownOver();
        res = await send(url, init);
        // Retried once already; still slow the rest of the scan down.
        if (res.status === 429) coolDown(res);
      }
      const headers: [string, string][] = [];
      res.headers.forEach((value, name) => headers.push([name, value]));
      return {
        status: res.status,
        statusText: res.statusText,
        headers,
        body: NULL_BODY_STATUSES.has(res.status) ? null : await res.arrayBuffer(),
        url: res.url || url,
        redirected: res.redirected,
      };
    });
  }

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    // Normalised so https://shop.com and https://shop.com/ share one request.
    const url = new URL(requestUrl(input)).toString();
    const method = (init?.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") return base(input, init);

    const accept = new Headers(init?.headers).get("accept") ?? "";
    const key = `${method} ${url} ${init?.redirect ?? "follow"} ${accept}`;
    let entry = cache.get(key);
    if (!entry) {
      entry = load(url, init);
      cache.set(key, entry);
    }
    const snap = await entry;
    const res = new Response(snap.body, {
      status: snap.status,
      statusText: snap.statusText,
      headers: snap.headers,
    });
    Object.defineProperty(res, "url", { value: snap.url });
    Object.defineProperty(res, "redirected", { value: snap.redirected });
    return res;
  }) as typeof fetch;
}
