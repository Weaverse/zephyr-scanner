import type { APIRoute } from "astro";
import { API_BASE } from "../../lib/api";

// Badge snippets copied before Dec 2026 point here (and at zephyr.build,
// which redirects here). The badge itself comes from the API; this route
// serves it from the main domain with the same caching, and keeps a copy in
// the edge cache so a busy store's badge doesn't hit the API on every view.
export const prerender = false;

const CACHE_CONTROL = "public, max-age=3600";

interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

function edgeCache(): EdgeCache | undefined {
  return (globalThis as { caches?: { default?: EdgeCache } }).caches?.default;
}

export const GET: APIRoute = async ({ params }) => {
  const file = (params.file ?? "").toLowerCase();
  const domain = file.endsWith(".svg") ? file.slice(0, -".svg".length) : "";
  if (!/^[a-z0-9.-]{1,253}$/.test(domain)) return new Response("Not found", { status: 404 });

  const cache = edgeCache();
  const key = new Request(`https://isyourstoreagentready.com/badge/${domain}.svg`);
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit;

  let upstream: Response;
  try {
    upstream = await fetch(`${API_BASE}/badge/${domain}.svg`);
  } catch {
    return new Response("Badge unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  if (!upstream.ok) {
    // 404: the store has no complete scan yet. Cached briefly so a missing
    // badge doesn't hit the API on every page view either.
    const status = upstream.status === 404 ? 404 : 502;
    return new Response(status === 404 ? "No scan for this store" : "Badge unavailable", {
      status,
      headers: { "Cache-Control": status === 404 ? "public, max-age=300" : "no-store" },
    });
  }

  const badge = new Response(await upstream.text(), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
      "Access-Control-Allow-Origin": "*",
    },
  });
  await cache?.put(key, badge.clone()).catch(() => undefined);
  return badge;
};
