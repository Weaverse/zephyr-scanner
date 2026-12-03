import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type RouteValue =
  | string
  | {
      body: string;
      status?: number;
      headers?: Record<string, string>;
    };

export type RouteMap = Record<string, RouteValue>;

const HERE = dirname(fileURLToPath(import.meta.url));

/** `calls` (optional) collects each requested URL, with " [accept]" when set. */
export function mockFetch(routes: RouteMap, calls?: string[]): typeof fetch {
  // A key ending in " [text/markdown]" only answers requests with that Accept header.
  const dispatch = (url: string, accept: string | null): Response => {
    const parsed = new URL(url);
    const keys = [url, parsed.pathname, `${parsed.origin}${parsed.pathname}`];
    const match =
      (accept ? keys.map((k) => routes[`${k} [${accept}]`]).find(Boolean) : undefined) ??
      routes[url] ??
      routes[parsed.pathname] ??
      routes[`${parsed.origin}${parsed.pathname}`];
    if (!match) {
      return new Response("not found", { status: 404 });
    }
    const r = typeof match === "string" ? { body: match } : match;
    return new Response(r.body, {
      status: r.status ?? 200,
      headers: r.headers ?? { "content-type": "text/plain" },
    });
  };

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    let currentUrl = typeof input === "string" ? input : input.toString();
    const redirectMode = init?.redirect ?? "follow";
    const accept = new Headers(init?.headers).get("accept");
    calls?.push(accept ? `${currentUrl} [${accept}]` : currentUrl);

    // Mirror real fetch's redirect handling so production and tests can't
    // diverge silently — production follows 30x by default; a mock that
    // returns the 30x verbatim would let checks that depend on the terminal
    // status pass in tests and false-positive live (e.g. ACP's 301 to a 404).
    for (let hop = 0; hop < 5; hop++) {
      const res = dispatch(currentUrl, accept);
      const isRedirect = res.status >= 300 && res.status < 400;
      if (!isRedirect || redirectMode !== "follow") {
        // Like real fetch, expose the final URL after followed redirects.
        Object.defineProperty(res, "url", { value: currentUrl });
        Object.defineProperty(res, "redirected", { value: hop > 0 });
        return res;
      }
      const location = res.headers.get("location");
      if (!location) return res;
      currentUrl = new URL(location, currentUrl).toString();
    }
    return new Response("too many redirects", { status: 508 });
  }) as typeof fetch;
}

export function fixture(checkId: string, name: string): string {
  return readFileSync(
    join(HERE, "..", "fixtures", checkId, name),
    "utf8",
  );
}

export function ctxFor(routes: RouteMap, origin = "https://example.com", calls?: string[]) {
  return {
    url: `${origin}/`,
    origin,
    fetch: mockFetch(routes, calls),
  };
}
