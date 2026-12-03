import type { CheckContext } from "../types.js";
import { blockOf, fetchText, httpStatusText, type Block } from "./http.js";

/**
 * UCP business profile, version 2026-08-25
 * (https://ucp.dev/latest/specification/overview/): a top-level `ucp`
 * object whose `version`, `services` and `payment_handlers` are required
 * (registries present even when empty) and `capabilities` is optional.
 */
export const UCP_WELL_KNOWN = "/.well-known/ucp";
export const UCP_CURRENT_VERSION = "2026-08-25";
/** Released UCP versions (https://github.com/Universal-Commerce-Protocol/ucp/releases). */
export const UCP_KNOWN_VERSIONS = new Set(["2026-08-25", "2026-04-08", "2026-01-23", "2026-01-11"]);
export const UCP_PERMALINK_CAPABILITY = "dev.ucp.shopping.permalink";
const MAX_PROFILE_BYTES = 200_000;

export interface UcpService {
  name: string;
  transport?: string;
  endpoint?: string;
}

export interface UcpProfile {
  url: string;
  /** Required members that are missing or of the wrong type. */
  missing: string[];
  version?: string;
  services: UcpService[];
  capabilities: string[];
  paymentHandlers: number;
  signingKeys: boolean;
  /** `config.endpoint` of dev.ucp.shopping.permalink, if advertised. */
  permalinkEndpoint?: string;
}

export type UcpLoad =
  | { kind: "ok"; profile: UcpProfile }
  | { kind: "blocked"; block: Block }
  | { kind: "missing"; url: string; status: number; detail: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

function isRegistry(value: Json): boolean {
  return (value !== null && typeof value === "object") || Array.isArray(value);
}

function entries(registry: Json): Array<[string, Json[]]> {
  if (!registry || typeof registry !== "object" || Array.isArray(registry)) return [];
  return Object.entries(registry).map(([name, list]) => [name, Array.isArray(list) ? list : [list]]);
}

export function readUcpProfile(url: string, json: Json): UcpProfile {
  const ucp = json?.ucp;
  const missing: string[] = [];
  if (!ucp || typeof ucp !== "object") missing.push("ucp");
  if (typeof ucp?.version !== "string") missing.push("ucp.version");
  if (!isRegistry(ucp?.services)) missing.push("ucp.services");
  if (!isRegistry(ucp?.payment_handlers)) missing.push("ucp.payment_handlers");

  const services = entries(ucp?.services).flatMap(([name, list]) =>
    list.map((s) => ({
      name,
      transport: typeof s?.transport === "string" ? s.transport : undefined,
      endpoint: typeof s?.endpoint === "string" ? s.endpoint : undefined,
    })),
  );
  const capabilityEntries = entries(ucp?.capabilities);
  const permalink = capabilityEntries.find(([name]) => name === UCP_PERMALINK_CAPABILITY)?.[1];
  const permalinkEndpoint = permalink?.map((c) => c?.config?.endpoint).find((e) => typeof e === "string");

  return {
    url,
    missing,
    version: typeof ucp?.version === "string" ? ucp.version : undefined,
    services,
    capabilities: capabilityEntries.map(([name]) => name),
    paymentHandlers: entries(ucp?.payment_handlers).length,
    signingKeys: Array.isArray(json?.keys) && json.keys.length > 0,
    permalinkEndpoint,
  };
}

/** Fetch and read /.well-known/ucp on the store's own domain. */
export async function loadUcp(ctx: Pick<CheckContext, "origin" | "fetch">): Promise<UcpLoad> {
  const url = new URL(UCP_WELL_KNOWN, ctx.origin).toString();
  const res = await fetchText(ctx, url);
  const block = blockOf(res);
  if (block) return { kind: "blocked", block };
  if (res.status < 200 || res.status >= 300) {
    return { kind: "missing", url, status: res.status, detail: `${url} answered ${httpStatusText(res)}` };
  }
  if (res.body.length > MAX_PROFILE_BYTES) {
    return { kind: "missing", url, status: res.status, detail: `${url} is larger than ${MAX_PROFILE_BYTES} bytes` };
  }
  try {
    return { kind: "ok", profile: readUcpProfile(url, JSON.parse(res.body)) };
  } catch {
    return { kind: "missing", url, status: res.status, detail: `${url} is not JSON` };
  }
}

/** MCP endpoints advertised by the profile's services. */
export function mcpEndpoints(profile: UcpProfile): string[] {
  return [...new Set(profile.services.filter((s) => s.transport === "mcp" && s.endpoint).map((s) => s.endpoint!))];
}
