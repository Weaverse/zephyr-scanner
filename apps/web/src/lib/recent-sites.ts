import { storeHost } from "./scan-client";

const KEY = "agent-ready:recent-sites";
const LEGACY_KEY = "agent-ready:last-scan";
const LIMIT = 8;

/** An empty list is authoritative. Null means storage is unavailable, not empty. */
function storedSites(): string[] | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) {
      const saved: unknown = JSON.parse(raw);
      if (!Array.isArray(saved)) return [];
      const hosts = saved.filter((site): site is string => typeof site === "string" && site === storeHost(site));
      return [...new Set(hosts)].slice(0, LIMIT);
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy === null) return [];
    const host = storeHost(legacy);
    const sites = host ? [host] : [];
    localStorage.setItem(KEY, JSON.stringify(sites));
    localStorage.removeItem(LEGACY_KEY);
    return sites;
  } catch (error) {
    return error instanceof SyntaxError ? [] : null;
  }
}

export function readRecentSites(): string[] {
  return storedSites() ?? [];
}

function update(change: (sites: string[]) => string[]): boolean {
  const sites = storedSites();
  if (sites === null) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(change(sites)));
    return true;
  } catch {
    return false;
  }
}

/** Return the hostname for the scan even when history cannot be saved. */
export function rememberSite(input: string): string | null {
  const host = storeHost(input);
  if (host) update((sites) => [host, ...sites.filter((site) => site !== host)].slice(0, LIMIT));
  return host;
}

export function removeSite(host: string): boolean {
  return update((sites) => sites.filter((site) => site !== host));
}
