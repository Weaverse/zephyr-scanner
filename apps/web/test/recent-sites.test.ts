// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readRecentSites, rememberSite, removeSite } from "../src/lib/recent-sites";

const KEY = "agent-ready:recent-sites";
const OLD = "agent-ready:last-scan";

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("recent sites in this browser", () => {
  it("moves a repeat to the front and evicts only the oldest of eight distinct sites", () => {
    for (let i = 1; i <= 8; i++) rememberSite(`store${i}.example`);
    rememberSite("https://Store1.Example:8443/private?item=123");
    rememberSite("store9.example");
    expect(readRecentSites()).toEqual([
      "store9.example", "store1.example", "store8.example", "store7.example",
      "store6.example", "store5.example", "store4.example", "store3.example",
    ]);
    expect(localStorage.getItem(KEY)).not.toMatch(/https:|8443|private|item=/);
  });

  it("migrates the old key once and never brings back a removed site", () => {
    localStorage.setItem(OLD, "Tide.Example");
    expect(readRecentSites()).toEqual(["tide.example"]);
    expect(localStorage.getItem(OLD)).toBeNull();
    rememberSite("pearl.example");
    removeSite("tide.example");
    expect(readRecentSites()).toEqual(["pearl.example"]);
    expect(localStorage.getItem(OLD)).toBeNull();
    removeSite("pearl.example");
    // Even if a tab running the old form writes again, the new list wins.
    localStorage.setItem(OLD, "tide.example");
    expect(readRecentSites()).toEqual([]);
  });

  it("does not offer non-hostname data and recovers from a corrupt list on the next submission", () => {
    localStorage.setItem(KEY, JSON.stringify(["tide.example/path", 2, null, "kelp.example"]));
    expect(readRecentSites()).toEqual(["kelp.example"]);
    localStorage.setItem(KEY, "{");
    rememberSite("new.example");
    expect(readRecentSites()).toEqual(["new.example"]);
  });

  it("keeps the legacy value if migration cannot save and survives blocked reads and writes", () => {
    localStorage.setItem(OLD, "tide.example");
    const deny = () => { throw new Error("Storage is unavailable"); };
    const storage = localStorage;
    vi.stubGlobal("localStorage", { getItem: storage.getItem.bind(storage), setItem: deny, removeItem: storage.removeItem.bind(storage) });
    expect(readRecentSites()).toEqual([]);
    expect(storage.getItem(OLD)).toBe("tide.example");
    storage.setItem(KEY, '["tide.example"]');
    vi.stubGlobal("localStorage", { getItem: deny, setItem: storage.setItem.bind(storage) });
    expect(rememberSite("pearl.example")).toBe("pearl.example");
    expect(removeSite("tide.example")).toBe(false);
    expect(storage.getItem(KEY)).toBe('["tide.example"]');
  });
});
