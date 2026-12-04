import { describe, expect, it } from "vitest";
import { OPENAPI_DOCUMENT } from "@agent-ready/discovery";
import { app } from "../src/index.js";

/** Each documented operation, with a concrete URL for its path template. */
const operations = Object.entries(OPENAPI_DOCUMENT.paths).flatMap(([template, item]) =>
  Object.keys(item).map((method) => ({
    method: method.toUpperCase(),
    template,
    url: template.replace("{domain}", "shop.dev").replace("{id}", "abc123def456"),
  })),
);

/** Hono's default 404 is plain text; every route the API defines answers with JSON, an image or 405. */
async function isUnrouted(res: Response): Promise<boolean> {
  return res.status === 404 && !(res.headers.get("content-type") ?? "").includes("json");
}

describe("OpenAPI description and the API's routes", () => {
  it.each(operations.map((o) => [`${o.method} ${o.template}`, o] as const))("%s is routed by the API", async (_, op) => {
    const res = await app.request(op.url, { method: op.method, body: op.method === "POST" ? "{}" : undefined }, {});
    expect(await isUnrouted(res)).toBe(false);
  });

  it("describes every route the API defines", () => {
    const routes = app.routes.filter((r) => r.method !== "ALL");
    expect(routes.length).toBeGreaterThan(10);
    for (const route of routes) {
      const pattern = new RegExp(`^${route.path.replace(/\./g, "\\.").replace(/:[^/]+/g, "[^/]+")}$`);
      const documented = operations.some((o) => o.method === route.method && pattern.test(o.url));
      expect(documented, `${route.method} ${route.path} isn't in the OpenAPI description`).toBe(true);
    }
  });
});
