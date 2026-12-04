import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { Window } from "happy-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ScanInput from "../src/components/ScanInput.astro";
import { readRecentSites, rememberSite } from "../src/lib/recent-sites";
import { autoScanOnLoad } from "../src/lib/scan-client";
import { bindScanForm } from "../src/lib/scan-form";

let html: string;
let form: HTMLFormElement;
let field: HTMLInputElement;
let panel: HTMLElement;
beforeAll(async () => {
  const container = await AstroContainer.create();
  html = await container.renderToString(ScanInput);
});
beforeEach(() => {
  const dom = new Window({ url: "http://localhost/" });
  vi.stubGlobal("window", dom);
  for (const name of ["document", "localStorage", "sessionStorage", "Node", "HTMLButtonElement", "Event", "KeyboardEvent"] as const) {
    vi.stubGlobal(name, dom[name]);
  }
  rememberSite("pearl.example");
  rememberSite("tide.example");
  document.body.innerHTML = html;
  form = document.querySelector("form")!;
  field = form.querySelector("input")!;
  panel = document.getElementById(field.getAttribute("aria-controls")!)!;
  vi.spyOn(window.location, "assign").mockImplementation(() => {});
  bindScanForm(form);
});
afterEach(() => {
  window.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function type(value: string) {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
function key(value: string) {
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }));
}
function button(label: string) {
  return panel.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
}

describe("homepage scan field", () => {
  it("starts empty, shows recent sites on focus, filters by hostname, and dismisses with focus in the field", () => {
    expect(field.value).toBe("");
    expect(panel.hidden).toBe(true);
    field.focus();
    expect(panel.hidden).toBe(false);
    expect([...panel.querySelectorAll('button[type="submit"]')].map((b) => b.textContent)).toEqual(["tide.example", "pearl.example"]);
    type("EAR");
    expect(button("Scan tide.example")).toBeNull();
    key("ArrowDown");
    expect(document.activeElement).toBe(button("Scan pearl.example"));
    key("Escape");
    expect(document.activeElement).toBe(field);
    expect(panel.hidden).toBe(true);
    expect(field.value).toBe("EAR");
    type("unknown");
    expect(panel.hidden).toBe(true);
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it.each(["recent site", "typed URL"])("starts the same scan from a %s and keeps only the hostname", (source) => {
    field.focus();
    if (source === "recent site") {
      type("pea");
      button("Scan pearl.example").click();
    } else {
      type("https://Pearl.Example:8443/private?item=123");
      form.requestSubmit();
    }
    expect(window.location.assign).toHaveBeenCalledWith("/scan/pearl.example");
    expect(autoScanOnLoad("pearl.example", true)).toBe(true);
    expect(readRecentSites()).toEqual(["pearl.example", "tide.example"]);
  });

  it("removes individual sites without scanning or losing keyboard focus, including the last one", () => {
    field.focus();
    button("Remove tide.example").focus();
    button("Remove tide.example").click();
    expect(document.activeElement).toBe(button("Remove pearl.example"));
    expect(readRecentSites()).toEqual(["pearl.example"]);
    button("Remove pearl.example").click();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(form.querySelector('[role="status"]')?.textContent).toBe("Removed pearl.example.");
    expect(readRecentSites()).toEqual([]);
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it("still validates and opens a typed site when browser history storage is blocked", () => {
    vi.stubGlobal("localStorage", { getItem() { throw new Error("Storage is unavailable"); }, setItem() { throw new Error("Storage is unavailable"); } });
    field.focus();
    expect(panel.hidden).toBe(true);
    type("not a domain");
    form.requestSubmit();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(window.location.assign).not.toHaveBeenCalled();
    type("kelp.example");
    form.requestSubmit();
    expect(window.location.assign).toHaveBeenCalledWith("/scan/kelp.example");
    expect(autoScanOnLoad("kelp.example", true)).toBe(true);
  });

  it("does not claim a site was removed if its storage became read-only", () => {
    field.focus();
    const storage = localStorage;
    vi.stubGlobal("localStorage", {
      getItem: storage.getItem.bind(storage),
      setItem() { throw new Error("Storage is read-only"); },
    });
    button("Remove tide.example").click();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(form.querySelector('[role="alert"]')?.textContent).toBe("Couldn't remove this site.");
    expect(readRecentSites()).toContain("tide.example");
  });

  it("offers the submitted site from an empty, usable field after Back restores the page", () => {
    field.focus();
    type("kelp.example");
    form.requestSubmit();
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(field.value).toBe("");
    expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    expect(panel.hidden).toBe(false);
    expect(button("Scan kelp.example")?.textContent).toBe("kelp.example");
  });
});
