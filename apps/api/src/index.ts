import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { renderBadge, type Grade } from "@agent-ready/badge";

import { API_VERSION, type Env } from "./env.js";
import { renderOgSvg, renderLeaderboardOgSvg } from "./og.js";
import { svgToPng } from "./og-png.js";
import { upsertAgentReadyContact } from "./marketing.js";
import { runChangeDetection } from "./cron.js";
import { planRescans, runRescanSlot } from "./nightly-rescans.js";
import { checkAndIncrement } from "./rate-limit.js";
import { cacheKeyForUrl } from "./cache-key.js";
import { persistScan, scanStore, targetFor } from "./scan.js";
import { parseStoreHost } from "./target.js";
import {
  leaderboardEntries,
  latestScanForDomain,
  readOgPng,
  readScanById,
  readScanCache,
  writeOgPng,
  type StoredScan,
} from "./storage.js";

export const app = new Hono<{ Bindings: Env }>();
app.use("*", cors());

app.get("/", (c) =>
  c.json({
    name: "agent-ready-scanner",
    version: API_VERSION,
    description: "Is your store agent-ready?",
    endpoints: [
      "/scan?url=https://example.com",
      "/badge/{domain}.svg",
      "/og/{domain}.svg",
      "/og/{domain}.png",
      "/leaderboard/og.png",
      "/leaderboard",
      "/scan/{id}",
      "/scan/latest/{domain}",
      "POST /subscribe",
    ],
    docs: "https://github.com/Weaverse/isyourstoreagentready",
  }),
);

app.get("/scan", async (c) => {
  const env = c.env;
  const raw = c.req.query("url");
  if (!raw) return c.json({ error: "missing url query param" }, 400);

  // Only plausible public store hostnames are scanned, so junk such as
  // `allbirds.com&quot` is rejected before any request or record is made.
  const host = parseStoreHost(raw);
  if (!host) return c.json({ error: "invalid url" }, 400);
  const target = targetFor(host);

  const fresh = c.req.query("fresh") === "true";
  if (!fresh) {
    const cached = await readScanCache(env, await cacheKeyForUrl(target.toString()));
    if (cached) {
      return c.json({ ...cached, meta: { ...cached.meta, cached: true } });
    }
  }

  // Rate-limit only when we'd actually run a fresh scan — cache hits above
  // are free. Internal callers (cron, warming) bypass via X-Agent-Ready-Internal.
  const limit = await checkAndIncrement(env, c.req.raw, target.toString());
  if (!limit.allowed) {
    return c.json(
      {
        error: limit.reason === "url-throttled"
          ? "scan rate-limited for this URL"
          : "rate limit exceeded",
        retryAfter: limit.retryAfterSeconds,
      },
      429,
      { "Retry-After": String(limit.retryAfterSeconds ?? 60) },
    );
  }

  const scan = await scanStore(host);
  await persistScan(env, scan);
  return c.json(scan);
});

// Latest stored scan for a domain. Never runs a scan: result pages read this,
// so crawlers can't trigger fresh scans by visiting them. Prefers the latest
// visible complete scan of any methodology, then a partial scan from the last hour.
app.get("/scan/latest/:domain", async (c) => {
  const host = parseStoreHost(c.req.param("domain"));
  if (!host) return c.json({ error: "invalid domain" }, 400);
  const scan =
    (await latestScanForDomain(c.env, host)) ??
    (await readScanCache(c.env, await cacheKeyForUrl(targetFor(host).toString())));
  if (!scan) return c.json({ error: "no scan for domain" }, 404);
  return c.json({ ...scan, meta: { ...scan.meta, cached: true } });
});

app.get("/scan/:id", async (c) => {
  const scan = await readScanById(c.env, c.req.param("id"));
  if (!scan) return c.json({ error: "scan not found" }, 404);
  return c.json({ ...scan, meta: { ...scan.meta, cached: true } });
});

app.get("/badge/:filename", async (c) => {
  const filename = c.req.param("filename");
  if (!filename.endsWith(".svg")) {
    return c.json({ error: "expected .svg suffix" }, 400);
  }
  const domain = parseStoreHost(filename.slice(0, -".svg".length));
  const scan = domain ? await latestScanForDomain(c.env, domain) : null;
  if (!scan) return c.json({ error: "no scan for domain" }, 404);

  const svg = renderBadge({
    grade: scan.score.grade as Grade,
    score: scan.score.overall as number,
  });
  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
});

function ogInputFromScan(scan: StoredScan) {
  return {
    domain: new URL(scan.target).hostname,
    score: scan.score.overall as number,
    grade: scan.score.grade as Grade,
    scannedAt: scan.scannedAt,
    categories: (scan.score.categories ?? []) as Array<{ category: string; score: number }>,
  };
}

// Leaderboard OG card — the social preview *is* the ranking. Lives under
// /leaderboard/ rather than /og/ so it can't collide with the /og/:filename
// (per-domain) route. Rendered fresh (the board moves as scans land) with a
// short edge cache. Two static routes share one handler — a mixed
// static+param segment (og.:ext) doesn't match in Hono's RegExpRouter.
async function leaderboardOg(c: Context<{ Bindings: Env }>, ext: "svg" | "png") {
  const entries = await leaderboardEntries(c.env, { period: "all", limit: 8 });
  const svg = renderLeaderboardOgSvg(
    entries.map((e) => ({
      rank: e.rank,
      domain: e.domain,
      score: e.score,
      grade: e.grade as Grade,
    })),
  );

  if (ext === "svg") {
    return new Response(svg, {
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    });
  }

  let png: Uint8Array;
  try {
    png = await svgToPng(svg);
  } catch (e) {
    return c.json({ error: `og render failed: ${(e as Error).message}` }, 500);
  }
  return new Response(png, {
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=3600",
    },
  });
}

app.get("/leaderboard/og.svg", (c) => leaderboardOg(c, "svg"));
app.get("/leaderboard/og.png", (c) => leaderboardOg(c, "png"));

app.get("/og/:filename", async (c) => {
  const filename = c.req.param("filename");
  const isSvg = filename.endsWith(".svg");
  const isPng = filename.endsWith(".png");
  if (!isSvg && !isPng) {
    return c.json({ error: "expected .svg or .png suffix" }, 400);
  }
  const domain = parseStoreHost(filename.slice(0, -(isSvg ? ".svg".length : ".png".length)));
  const scan = domain ? await latestScanForDomain(c.env, domain) : null;
  if (!scan) return c.json({ error: "no scan for domain" }, 404);

  if (isSvg) {
    const svg = renderOgSvg(ogInputFromScan(scan));
    return new Response(svg, {
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=3600",
      },
    });
  }

  // PNG path — cached in R2 keyed by scan id (the OG image is invariant
  // for a given scan, so we only render once per scan id).
  const cached = scan.id ? await readOgPng(c.env, scan.id) : null;
  if (cached) {
    return new Response(cached, {
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=86400",
      },
    });
  }

  const svg = renderOgSvg(ogInputFromScan(scan));
  let png: Uint8Array;
  try {
    png = await svgToPng(svg);
  } catch (e) {
    return c.json({ error: `og render failed: ${(e as Error).message}` }, 500);
  }

  if (scan.id) {
    c.executionCtx.waitUntil(writeOgPng(c.env, scan.id, png));
  }

  return new Response(png, {
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=86400",
    },
  });
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post("/subscribe", async (c) => {
  let body: { email?: unknown; domain?: unknown };
  try {
    body = (await c.req.json()) as typeof body;
  } catch {
    return c.json({ error: "invalid JSON body" }, 400);
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const domainRaw = typeof body.domain === "string" ? body.domain.trim() : "";
  if (!email || !EMAIL_RE.test(email)) {
    return c.json({ error: "invalid email" }, 400);
  }
  if (!domainRaw) {
    return c.json({ error: "missing domain" }, 400);
  }
  const domain = parseStoreHost(domainRaw);
  if (!domain) return c.json({ error: "invalid domain" }, 400);

  try {
    await upsertAgentReadyContact(c.env, {
      email,
      shopDomain: domain,
      event: "zephyr_subscribed",
      source: "zephyr",
    });
  } catch (e) {
    return c.json(
      { error: "subscription upstream unavailable", detail: (e as Error).message },
      502,
    );
  }

  return c.json({ ok: true, email, domain });
});

app.get("/leaderboard", async (c) => {
  const periodParam = c.req.query("period") ?? "30d";
  const period: "7d" | "30d" | "all" =
    periodParam === "7d" || periodParam === "all" ? periodParam : "30d";
  const category = c.req.query("category") ?? undefined;
  const limit = Number(c.req.query("limit") ?? 50);

  const entries = await leaderboardEntries(c.env, {
    period,
    category,
    limit: Number.isFinite(limit) ? limit : 50,
  });
  return c.json({ period, category: category ?? null, entries });
});

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env) {
    const minute = Math.floor(controller.scheduledTime / 60_000) * 60_000;
    switch (controller.cron) {
      case "45 1 * * *":
        await planRescans(env, minute);
        break;
      case "*/5 2-4 * * *":
        // Only the paired retry slot may revisit a store. Don't replay a failed scan batch.
        controller.noRetry();
        await runRescanSlot(env, minute);
        break;
      case "15 5 * * *":
        await runChangeDetection(env, minute);
        break;
    }
  },
};
