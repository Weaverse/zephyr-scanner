import { readRecentSites, rememberSite, removeSite } from "./recent-sites";
import { requestAutoScan } from "./scan-client";

export function bindScanForm(form: HTMLFormElement): void {
  const field = form.querySelector("input")!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const error = form.querySelector<HTMLElement>('[role="alert"]')!;
  const status = form.querySelector<HTMLElement>('[role="status"]')!;
  const panel = form.querySelector<HTMLElement>("#recent-sites")!;
  const list = panel.querySelector("ul")!;
  const template = form.querySelector("template")!;
  let historyAvailable = true;

  function close() {
    panel.hidden = true;
    status.textContent = "";
  }

  function setScanning(scanning: boolean) {
    submit.disabled = scanning;
    submit.firstElementChild!.textContent = scanning ? "Scanning…" : "Scan now";
    (submit.lastElementChild as HTMLElement).hidden = scanning;
  }

  function show() {
    const sites = historyAvailable ? readRecentSites() : [];
    const query = field.value.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0];
    const matches = sites.filter((site) => site.includes(query));
    list.replaceChildren();
    for (const [index, host] of matches.entries()) {
      const row = template.content.cloneNode(true) as DocumentFragment;
      const [scan, remove] = row.querySelectorAll("button");
      scan.value = host;
      scan.textContent = host;
      scan.setAttribute("aria-label", `Scan ${host}`);
      remove.setAttribute("aria-label", `Remove ${host}`);
      remove.addEventListener("click", () => {
        if (!removeSite(host)) {
          historyAvailable = false;
          field.focus();
          close();
          error.textContent = "Couldn't remove this site.";
          return;
        }
        show();
        const remaining = list.querySelectorAll<HTMLButtonElement>('button[type="button"]');
        (remaining[Math.min(index, remaining.length - 1)] ?? field).focus();
        status.textContent = `Removed ${host}.`;
      });
      list.append(row);
    }
    panel.hidden = !matches.length;
    status.textContent = matches.length === 1 ? "1 recent site available."
      : matches.length ? `${matches.length} recent sites available.`
      : sites.length ? "No matching recent sites." : "";
  }

  field.addEventListener("focus", show);
  field.addEventListener("click", () => { if (panel.hidden) show(); });
  field.addEventListener("input", () => {
    error.textContent = "";
    field.removeAttribute("aria-invalid");
    show();
  });
  form.addEventListener("focusout", (event) => {
    if (event.relatedTarget instanceof Node && !form.contains(event.relatedTarget)) close();
  });
  document.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Node && !form.contains(event.target)) close();
  });
  form.addEventListener("keydown", (event) => {
    if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      field.focus();
      close();
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const target = event.target;
    if (target !== field && !(target instanceof HTMLButtonElement && list.contains(target))) return;
    if (panel.hidden) show();
    const type = target instanceof HTMLButtonElement ? target.type : "submit";
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>(`button[type="${type}"]`));
    if (!buttons.length) return;
    event.preventDefault();
    const at = buttons.indexOf(target as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? Math.min(at + 1, buttons.length - 1) : at < 0 ? buttons.length - 1 : at - 1;
    (buttons[next] ?? field).focus();
  });

  // Both the typed URL and the recent-site buttons submit this form.
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = (event.submitter instanceof HTMLButtonElement && event.submitter.value) || field.value;
    const host = rememberSite(value);
    if (!host) {
      error.textContent = value.trim() ? "That doesn't look like a valid URL." : "Please enter a URL.";
      field.setAttribute("aria-invalid", "true");
      field.focus();
      return;
    }
    close();
    setScanning(true);
    requestAutoScan(host);
    window.location.assign(`/scan/${encodeURIComponent(host)}`);
  });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    form.reset();
    setScanning(false);
    error.textContent = "";
    field.removeAttribute("aria-invalid");
    if (document.activeElement === field) show();
    else close();
  });
  // Someone can focus the server-rendered field before this module is ready.
  if (document.activeElement === field) show();
}
