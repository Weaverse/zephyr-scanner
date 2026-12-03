import { resultPageUrl } from "@agent-ready/discovery";
import { runScan, scanMessage } from "./scan-client";

/**
 * WebMCP tools (webmachinelearning.github.io/webmcp): an agent in the
 * visitor's browser can scan a store or open its result. Scans run from this
 * browser, like the Scan button, so the API limits them by the visitor's IP.
 */

export interface WebMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
  execute(input: Record<string, unknown>): unknown;
}

interface ModelContext {
  registerTool(tool: WebMcpTool, options?: { signal?: AbortSignal }): unknown;
}

/** document.modelContext in current drafts; older Chrome builds put it on navigator. */
export function findModelContext(): ModelContext | undefined {
  const fromDocument =
    typeof document === "undefined" ? undefined : (document as unknown as { modelContext?: ModelContext }).modelContext;
  const fromNavigator =
    typeof navigator === "undefined" ? undefined : (navigator as unknown as { modelContext?: ModelContext }).modelContext;
  const context = fromDocument ?? fromNavigator;
  return typeof context?.registerTool === "function" ? context : undefined;
}

/** A store's hostname from a domain or URL, or null when it can't be one. The API checks it again. */
export function storeHost(input: unknown): string | null {
  if (typeof input !== "string" || input.trim() === "") return null;
  const raw = input.trim().toLowerCase();
  let host: string;
  try {
    host = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/\.$/, "");
  } catch {
    return null;
  }
  return host.length <= 253 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

const NOT_A_DOMAIN = "That isn't a store domain. Use one such as allbirds.com.";

const domainInput = {
  type: "string",
  description: "The store's domain, such as allbirds.com. A full URL works too.",
};

export function webMcpTools(navigate: (path: string) => void = (path) => location.assign(path)): WebMcpTool[] {
  return [
    {
      name: "scan_store",
      description:
        "Scan an online store for AI shopping agent readiness from this browser, within this visitor's scan limits. Returns the score and grade, or why the scan didn't run.",
      inputSchema: {
        type: "object",
        properties: {
          domain: domainInput,
          fresh: { type: "boolean", description: "Run a new scan instead of returning one from the last hour." },
        },
        required: ["domain"],
      },
      annotations: { readOnlyHint: false },
      async execute(input) {
        const domain = storeHost(input.domain);
        if (!domain) return { error: NOT_A_DOMAIN };
        const outcome = await runScan(domain, { fresh: input.fresh === true });
        const resultUrl = resultPageUrl(domain);
        if (outcome.kind === "done") {
          return { domain, status: "done", score: outcome.overall ?? null, grade: outcome.grade ?? null, resultUrl };
        }
        return { domain, status: outcome.kind, message: scanMessage(outcome), resultUrl };
      },
    },
    {
      name: "open_store_result",
      description: "Open a store's Agent Ready result page in this tab. It shows the latest scan and never starts one.",
      inputSchema: { type: "object", properties: { domain: domainInput }, required: ["domain"] },
      annotations: { readOnlyHint: true },
      execute(input) {
        const domain = storeHost(input.domain);
        if (!domain) return { error: NOT_A_DOMAIN };
        navigate(`/scan/${domain}`);
        return { opened: resultPageUrl(domain) };
      },
    },
  ];
}

/** Registers the tools when the browser has WebMCP. Returns how many were registered. */
export function registerWebMcpTools(context = findModelContext(), tools = webMcpTools()): number {
  if (!context) return 0;
  const warn = (error: unknown) => console.warn("WebMCP tool registration failed", error);
  for (const tool of tools) {
    try {
      Promise.resolve(context.registerTool(tool)).catch(warn);
    } catch (error) {
      warn(error);
    }
  }
  return tools.length;
}
