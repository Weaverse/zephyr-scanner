import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import registryListing from "../../../server.json";
import {
  AI_CATALOG,
  API_CATALOG,
  API_ORIGIN,
  CHECK_STORE_SKILL,
  MCP_ENDPOINT,
  MCP_SERVER_CARD,
  MCP_TOOLS,
  OPENAPI_DOCUMENT,
  SITE_ORIGIN,
  SUPPORTED_PROTOCOL_VERSIONS,
  agentSkillsIndex,
} from "../src/index.js";

describe("MCP server card (SEP-2127, server-card v1 schema)", () => {
  it("has the v1 $schema, a reverse-DNS name and a short description", () => {
    expect(MCP_SERVER_CARD.$schema).toBe("https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
    expect(MCP_SERVER_CARD.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
    expect(MCP_SERVER_CARD.description.length).toBeGreaterThan(0);
    expect(MCP_SERVER_CARD.description.length).toBeLessThanOrEqual(100);
    expect(MCP_SERVER_CARD.version).not.toMatch(/[\^~>=*x]/);
  });

  it("points to the API's streamable HTTP endpoint and keeps the registry listing aligned with the card", () => {
    expect(MCP_SERVER_CARD.remotes).toEqual([
      { type: "streamable-http", url: MCP_ENDPOINT, supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS] },
    ]);
    expect(MCP_ENDPOINT).toBe(`${API_ORIGIN}/mcp`);
    expect(registryListing).toMatchObject({
      description: MCP_SERVER_CARD.description,
      remotes: [{ type: "streamable-http", url: MCP_ENDPOINT }],
    });
    expect(MCP_SERVER_CARD).not.toHaveProperty("tools");
    expect(MCP_SERVER_CARD).not.toHaveProperty("capabilities");
  });
});

describe("agent skills index (Agent Skills Discovery v0.2.0)", () => {
  it("lists the skill with the SHA-256 of the exact SKILL.md bytes", async () => {
    const index = await agentSkillsIndex();
    expect(index.$schema).toBe("https://schemas.agentskills.io/discovery/0.2.0/schema.json");
    const digest = `sha256:${createHash("sha256").update(CHECK_STORE_SKILL.markdown, "utf8").digest("hex")}`;
    expect(index.skills).toEqual([
      {
        name: "check-store-agent-readiness",
        type: "skill-md",
        description: CHECK_STORE_SKILL.description,
        url: "/.well-known/agent-skills/check-store-agent-readiness/SKILL.md",
        digest,
      },
    ]);
  });

  it("names the skill per the Agent Skills spec and repeats name and description in SKILL.md front matter", () => {
    const { name, description, markdown } = CHECK_STORE_SKILL;
    expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(name.length).toBeLessThanOrEqual(64);
    expect(description.length).toBeLessThanOrEqual(1024);
    const front = /^---\n([\s\S]*?)\n---\n/.exec(markdown)?.[1];
    expect(front?.split("\n")).toEqual([`name: ${name}`, `description: ${description}`]);
    // A plain YAML scalar can't hold ": " or " #".
    expect(description).not.toMatch(/: | #/);
  });

  it("describes every MCP tool the server has", () => {
    for (const tool of MCP_TOOLS) expect(CHECK_STORE_SKILL.markdown).toContain(`\`${tool.name}\``);
  });
});

describe("API catalog (RFC 9727 linkset)", () => {
  it("lists the HTTP API and the MCP server, each with a description and documentation", () => {
    expect(API_CATALOG.linkset.map((e) => e.anchor)).toEqual([API_ORIGIN, MCP_ENDPOINT]);
    for (const entry of API_CATALOG.linkset) {
      for (const rel of ["service-desc", "service-doc"] as const) {
        expect(entry[rel].length).toBeGreaterThan(0);
        for (const link of entry[rel]) {
          expect(new URL(link.href).protocol).toBe("https:");
          expect(link.type).toMatch(/^[a-z]+\/[a-z0-9.+-]+/);
        }
      }
    }
    expect(API_CATALOG.linkset[0]?.["service-desc"][0]?.href).toBe(`${SITE_ORIGIN}/openapi.json`);
  });
});

describe("ARD manifest (ARD v0.91 entries in an AI Catalog v0.9 document)", () => {
  it("declares a spec version and a host", () => {
    expect(AI_CATALOG.specVersion).toBe("0.9");
    expect(AI_CATALOG.host.displayName).toBe("Agent Ready");
    expect(AI_CATALOG.host.identifier).toBe("isyourstoreagentready.com");
  });

  it.each(AI_CATALOG.entries.map((e) => [e.identifier, e] as const))("entry %s is a valid ARD entry", (_, entry) => {
    expect(entry.identifier).toMatch(/^urn:air:isyourstoreagentready\.com:[^:]+(:[^:]+)?$/);
    expect(entry.displayName.length).toBeGreaterThan(0);
    // ARD's conformance tester warns on media types outside application/.
    expect(entry.type).toMatch(/^application\/[a-z0-9.+-]+/);
    // Exactly one of url or data.
    expect("url" in entry).toBe(true);
    expect("data" in entry).toBe(false);
    expect(new URL(entry.url).origin).toBe(SITE_ORIGIN);
    expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);
    expect(entry.representativeQueries.length).toBeLessThanOrEqual(5);
  });

  it("lists the MCP server card, the skill, the OpenAPI description and the API catalog", () => {
    expect(AI_CATALOG.entries.map((e) => new URL(e.url).pathname)).toEqual([
      "/.well-known/mcp/server-card.json",
      CHECK_STORE_SKILL.path,
      "/openapi.json",
      "/.well-known/api-catalog",
    ]);
    expect(AI_CATALOG.entries[0]?.capabilities).toEqual(MCP_TOOLS.map((t) => t.name));
  });
});

describe("OpenAPI description", () => {
  it("is OpenAPI 3.1 for the API origin, with unique operation IDs and resolvable $refs", () => {
    expect(OPENAPI_DOCUMENT.openapi).toBe("3.1.0");
    expect(OPENAPI_DOCUMENT.servers).toEqual([{ url: API_ORIGIN }]);
    const ids: string[] = [];
    for (const item of Object.values(OPENAPI_DOCUMENT.paths)) {
      for (const op of Object.values(item) as Array<{ operationId: string; summary: string; responses: object }>) {
        ids.push(op.operationId);
        expect(op.summary.length).toBeGreaterThan(0);
        expect(Object.keys(op.responses).length).toBeGreaterThan(0);
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
    const refs = [...JSON.stringify(OPENAPI_DOCUMENT).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    for (const name of refs) expect(OPENAPI_DOCUMENT.components.schemas).toHaveProperty(name as string);
  });
});

describe("MCP tools", () => {
  it("have unique header-safe names and object input schemas", () => {
    const names = MCP_TOOLS.map((t) => t.name);
    expect(names).toEqual(["get_store_result", "scan_store", "get_leaderboard"]);
    for (const tool of MCP_TOOLS) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_.-]{1,128}$/);
      expect(tool.inputSchema.type).toBe("object");
    }
  });
});

describe("agent-facing text", () => {
  it("has no em or en dashes", () => {
    const text = JSON.stringify([MCP_SERVER_CARD, MCP_TOOLS, CHECK_STORE_SKILL, OPENAPI_DOCUMENT, API_CATALOG, AI_CATALOG]);
    expect(text).not.toMatch(/[–—]/);
  });
});
