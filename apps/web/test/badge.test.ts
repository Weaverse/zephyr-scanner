import type { APIContext } from "astro";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API_BASE } from "../src/lib/api";
import { badgeEmbed } from "../src/lib/share";
import { GET as badge } from "../src/pages/badge/[file]";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("main-domain badge URL", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>agent ready</text></svg>';
  const request = (file: string) => badge({ params: { file } } as unknown as APIContext);

  it("serves the store's badge from the API, cacheable and embeddable", async () => {
    const fetchMock = vi.fn(async () => new Response(svg, { status: 200, headers: { "content-type": "image/svg+xml" } }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await request("Allbirds.com.svg");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(svg);
    expect(res.headers.get("Content-Type")).toBe("image/svg+xml; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${API_BASE}/badge/allbirds.com.svg`);
  });

  it("answers from the edge cache without calling the API again", async () => {
    const stored = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: {
        match: async (req: Request) => stored.get(req.url)?.clone(),
        put: async (req: Request, res: Response) => void stored.set(req.url, res),
      },
    });
    const fetchMock = vi.fn(async () => new Response(svg, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await request("allbirds.com.svg");
    const second = await request("allbirds.com.svg");
    expect(await second.text()).toBe(svg);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("is a 404 for a store without a scan or a path that isn't a badge", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "no scan for domain" }), { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await request("newstore.com.svg")).status).toBe(404);
    expect((await request("allbirds.com.png")).status).toBe(404);
    expect((await request("..%2Fetc.svg")).status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("the embed snippet points at the API's badge, which works without the website", () => {
    expect(badgeEmbed("allbirds.com", "A", 95)).toBe(
      '<a href="https://isyourstoreagentready.com/scan/allbirds.com">\n  <img src="https://api.isyourstoreagentready.com/badge/allbirds.com.svg" alt="Agent readiness: A 95" />\n</a>',
    );
  });
});
