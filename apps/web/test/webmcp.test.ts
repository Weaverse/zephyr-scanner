import { afterEach, describe, expect, it, vi } from "vitest";
import { API_BASE } from "../src/lib/api";
import { findModelContext, registerWebMcpTools, storeHost, webMcpTools, type WebMcpTool } from "../src/lib/webmcp";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fakeContext = () => {
  const tools: WebMcpTool[] = [];
  return { tools, registerTool: vi.fn(async (tool: WebMcpTool) => void tools.push(tool)) };
};

describe("WebMCP feature detection", () => {
  it("uses document.modelContext, falls back to navigator.modelContext, and needs registerTool", () => {
    const onDocument = fakeContext();
    const onNavigator = fakeContext();
    vi.stubGlobal("document", { modelContext: onDocument });
    vi.stubGlobal("navigator", { modelContext: onNavigator });
    expect(findModelContext()).toBe(onDocument);
    vi.stubGlobal("document", {});
    expect(findModelContext()).toBe(onNavigator);
    vi.stubGlobal("navigator", { modelContext: {} });
    expect(findModelContext()).toBeUndefined();
  });

  it("registers the scan and open tools with input schemas, and does nothing without WebMCP", () => {
    const context = fakeContext();
    expect(registerWebMcpTools(context)).toBe(2);
    expect(context.tools.map((t) => t.name)).toEqual(["scan_store", "open_store_result"]);
    for (const tool of context.tools) {
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.inputSchema).toMatchObject({ type: "object", required: ["domain"] });
    }
    expect(registerWebMcpTools(undefined)).toBe(0);
  });

  it("keeps registering when one registration fails", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const context = fakeContext();
    context.registerTool.mockImplementationOnce(() => {
      throw new Error("not allowed");
    });
    registerWebMcpTools(context);
    expect(context.tools.map((t) => t.name)).toEqual(["open_store_result"]);
  });
});

describe("WebMCP tools", () => {
  const [scan, open] = webMcpTools((path) => navigations.push(path));
  const navigations: string[] = [];

  it("scan_store scans from this browser through the API's /scan and returns the score", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ score: { overall: 95, grade: "A" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await scan!.execute({ domain: "https://Allbirds.com/products/x" });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${API_BASE}/scan?url=allbirds.com`);
    expect(result).toEqual({ domain: "allbirds.com", status: "done", score: 95, grade: "A", resultUrl: "https://isyourstoreagentready.com/scan/allbirds.com" });
  });

  it("scan_store passes on the visitor's limit with the wait", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "rate limit exceeded", retryAfter: 600 }), { status: 429 })));
    expect(await scan!.execute({ domain: "allbirds.com", fresh: true })).toMatchObject({
      status: "visitor-throttled",
      message: "You've run too many scans this hour. Try again in about 10 minutes.",
    });
  });

  it("open_store_result opens the store's result page, and both tools reject something that isn't a domain", async () => {
    expect(open!.execute({ domain: "kith.com" })).toEqual({ opened: "https://isyourstoreagentready.com/scan/kith.com" });
    expect(navigations).toEqual(["/scan/kith.com"]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const domain of ["localhost", "not a domain", "", 42]) {
      expect(storeHost(domain)).toBeNull();
      expect(open!.execute({ domain })).toHaveProperty("error");
      expect(await scan!.execute({ domain })).toHaveProperty("error");
    }
    expect(navigations).toEqual(["/scan/kith.com"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
