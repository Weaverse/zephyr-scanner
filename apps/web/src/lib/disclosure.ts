import { bindPanel, hiddenAttrs } from "@ui-sdk/core";

/**
 * Check rows and their raw evidence on the result page open and close with
 * UI SDK's bindPanel. The page renders every panel on the server, outside any
 * React island, so crawlers and the Markdown version (src/lib/agent.ts, which
 * leaves out island content) keep every check's detail. A closed panel is
 * hidden="until-found", so find in page can still open it.
 *
 * Markup: a button with data-disclosure-trigger and aria-controls, and the
 * panel it controls with data-disclosure-panel. The button can sit in a row
 * marked data-disclosure-row, whose words stay plain text; a click anywhere
 * on the row presses the button.
 */

type Opening = "mount" | "instant" | "animate";
interface PanelState {
  open: boolean;
  exiting: boolean;
  opening: Opening;
}

function panelStore(initial: PanelState) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next: Partial<PanelState>) {
      state = { ...state, ...next };
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Binds one trigger to its panel. Returns the cleanup, or undefined when the markup is incomplete. */
export function bindDisclosure(trigger: HTMLButtonElement): (() => void) | undefined {
  const panel = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
  if (!panel || panel.dataset.bound !== undefined) return undefined;
  panel.dataset.bound = "";

  const store = panelStore({ open: trigger.getAttribute("aria-expanded") === "true", exiting: false, opening: "mount" });

  const render = () => {
    const { open, exiting } = store.get();
    trigger.setAttribute("aria-expanded", String(open));
    // While open, or animating closed, the panel has no hidden attribute;
    // once closed, bindPanel keeps it hidden="until-found".
    if (hiddenAttrs(open || exiting, true).hidden === undefined) panel.removeAttribute("hidden");
  };
  const offRender = store.subscribe(render);

  const unbind = bindPanel(panel, {
    size: (el, height) => {
      el.style.setProperty("--panel-height", height);
      // Clip only while the height animates, so focus rings inside an open panel show in full.
      el.style.overflow = height === "auto" ? "" : "hidden";
    },
    isOpen: () => store.get().open,
    isExiting: () => store.get().exiting,
    isFindable: () => true,
    opening: () => store.get().opening,
    // Find in page matched text in a closed panel: open it at once.
    reveal: () => store.set({ open: true, exiting: false, opening: "instant" }),
    trigger: () => trigger,
    subscribe: store.subscribe,
    settled: () => {},
    exited: () => store.set({ exiting: false }),
  });

  const toggle = () => {
    const { open } = store.get();
    store.set(open ? { open: false, exiting: true, opening: "animate" } : { open: true, exiting: false, opening: "animate" });
  };
  trigger.addEventListener("click", toggle);

  return () => {
    trigger.removeEventListener("click", toggle);
    unbind();
    offRender();
    delete panel.dataset.bound;
  };
}

/** A click on a row presses its button, unless it landed on a link or another control, or ended a text selection. */
function pressFromRow(event: MouseEvent): void {
  const row = event.currentTarget as HTMLElement;
  const target = event.target as Element;
  if (target.closest("a, button, input, select, textarea, summary")) return;
  if (window.getSelection()?.toString()) return;
  row.querySelector<HTMLButtonElement>("button[data-disclosure-trigger]")?.click();
}

/** Binds every disclosure trigger under `root`, and the rows that hold them. */
export function enhanceDisclosures(root: ParentNode = document): void {
  for (const trigger of root.querySelectorAll<HTMLButtonElement>("button[data-disclosure-trigger]")) {
    bindDisclosure(trigger);
  }
  for (const row of root.querySelectorAll<HTMLElement>("[data-disclosure-row]")) {
    if (row.dataset.rowBound !== undefined) continue;
    row.dataset.rowBound = "";
    row.addEventListener("click", pressFromRow);
  }
}
