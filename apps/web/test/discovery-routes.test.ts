import { createHash } from "node:crypto";
import type { APIContext } from "astro";
import { describe, expect, it } from "vitest";
import * as aiCatalog from "../src/pages/.well-known/ai-catalog.json";
import * as apiCatalog from "../src/pages/.well-known/api-catalog";
import * as ard from "../src/pages/.well-known/ard.json";
import * as skillsIndex from "../src/pages/.well-known/agent-skills/[file]";
import * as skill from "../src/pages/.well-known/agent-skills/check-store-agent-readiness/SKILL.md";
import * as serverCard from "../src/pages/.well-known/mcp/server-card.json";
import * as openapi from "../src/pages/openapi.json";

type Route = { GET: (ctx: APIContext) => Response | Promise<Response>; HEAD: (ctx: APIContext) => Response | Promise<Response> };

async function call(route: Route, path: string, init: RequestInit = {}) {
  const request = new Request(`https://isyourstoreagentready.com${path}`, init);
  const params = { file: path.split("/").pop() };
  const res = await (init.method === "HEAD" ? route.HEAD : route.GET)({ request, params } as unknown as APIContext);
  return { res, text: await res.text() };
}

describe("well-known documents", () => {
  it.each([
    ["/.well-known/api-catalog", apiCatalog, 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"'],
    ["/.well-known/mcp/server-card.json", serverCard, "application/json"],
    ["/.well-known/agent-skills/index.json", skillsIndex, "application/json"],
    ["/.well-known/ard.json", ard, "application/json"],
    ["/.well-known/ai-catalog.json", aiCatalog, "application/json"],
    ["/openapi.json", openapi, "application/vnd.oai.openapi+json;version=3.1"],
  ] as const)("%s is valid JSON with its media type, open CORS and caching", async (path, route, type) => {
    const { res, text } = await call(route as Route, path);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(type);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
    expect(() => JSON.parse(text)).not.toThrow();
  });

  it("the API catalog is a linkset whose entries name an API and its description", async () => {
    const { text } = await call(apiCatalog as Route, "/.well-known/api-catalog", { headers: { Accept: "application/linkset+json, application/json" } });
    const { linkset } = JSON.parse(text) as { linkset: Array<Record<string, unknown>> };
    expect(linkset.length).toBeGreaterThan(0);
    for (const entry of linkset) {
      expect(typeof entry.anchor).toBe("string");
      expect(entry["service-desc"]).toBeInstanceOf(Array);
    }
  });

  it("the server card and AI catalog answer with their specific media types when asked", async () => {
    const card = await call(serverCard as Route, "/.well-known/mcp/server-card.json", { headers: { Accept: "application/mcp-server-card+json" } });
    expect(card.res.headers.get("Content-Type")).toBe("application/mcp-server-card+json");
    expect(card.res.headers.get("Vary")).toBe("Accept");
    expect(JSON.parse(card.text)).toMatchObject({ name: "com.isyourstoreagentready/agent-ready", remotes: [{ url: "https://api.isyourstoreagentready.com/mcp" }] });
    const catalog = await call(aiCatalog as Route, "/.well-known/ai-catalog.json", { headers: { Accept: "application/ai-catalog+json" } });
    expect(catalog.res.headers.get("Content-Type")).toBe("application/ai-catalog+json");
    expect(JSON.parse(catalog.text)).toMatchObject({ specVersion: "0.9", host: { displayName: "Agent Ready" } });
  });

  it("the skills index digest is the SHA-256 of the SKILL.md the site serves, and both answer HEAD", async () => {
    const index = JSON.parse((await call(skillsIndex as Route, "/.well-known/agent-skills/index.json")).text) as {
      $schema: string;
      skills: Array<{ url: string; digest: string; type: string }>;
    };
    expect(index.$schema).toBe("https://schemas.agentskills.io/discovery/0.2.0/schema.json");
    const [entry] = index.skills;
    const served = await call(skill as Route, entry!.url);
    expect(served.res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(served.text).toMatch(/^---\nname: check-store-agent-readiness\n/);
    expect(entry!.digest).toBe(`sha256:${createHash("sha256").update(served.text, "utf8").digest("hex")}`);

    expect((await call(skillsIndex as Route, "/.well-known/agent-skills/other.json")).res.status).toBe(404);
    for (const [route, path] of [[skillsIndex, "/.well-known/agent-skills/index.json"], [skill, entry!.url]] as const) {
      const head = await call(route as Route, path, { method: "HEAD" });
      expect(head.res.status).toBe(200);
      expect(head.text).toBe("");
    }
  });
});
