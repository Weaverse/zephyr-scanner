import { Field, FieldControl, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { type ChangeEvent, useRef, useState } from "react";

// "All" has no category in the URL.
const CATEGORIES = [
  { value: "", label: "All" },
  { value: "commerce", label: "Commerce" },
  { value: "product-data", label: "Product Data" },
  { value: "checkout", label: "Checkout" },
  { value: "discoverability", label: "Discoverability" },
  { value: "content", label: "Content" },
];

const PERIODS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "all", label: "All time" },
];

/** The id of the server-rendered results the filter replaces (src/pages/leaderboard.astro). */
const RESULTS_ID = "leaderboard-results";

function leaderboardUrl(category: string, period: string): string {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (period) params.set("period", period);
  const search = params.toString();
  return `${window.location.pathname}${search ? `?${search}` : ""}`;
}

/**
 * The leaderboard filter applies as soon as a choice changes. Instead of
 * loading a new page, which would move focus and change the context while
 * someone is still choosing, it fetches the server-rendered leaderboard for
 * the new filter, swaps in its results and updates the address. If that
 * fails, it opens the filtered page.
 */
export default function LeaderboardFilter({
  initialCategory,
  initialPeriod,
}: {
  initialCategory: string;
  initialPeriod: string;
}) {
  const [category, setCategory] = useState(initialCategory);
  const [period, setPeriod] = useState(initialPeriod);
  const pending = useRef<AbortController | null>(null);

  async function apply(nextCategory: string, nextPeriod: string) {
    const url = leaderboardUrl(nextCategory, nextPeriod);
    const results = document.getElementById(RESULTS_ID);
    if (!results) {
      window.location.assign(url);
      return;
    }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    results.setAttribute("aria-busy", "true");
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { Accept: "text/html" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const page = new DOMParser().parseFromString(await res.text(), "text/html");
      const next = page.getElementById(RESULTS_ID);
      if (!next) throw new Error("no results in the page");
      results.innerHTML = next.innerHTML;
      window.history.replaceState(window.history.state, "", url);
    } catch {
      if (controller.signal.aborted) return;
      window.location.assign(url);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        results.removeAttribute("aria-busy");
      }
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <Field className="flex flex-col gap-1.5">
        <FieldLabel className="text-xs font-semibold text-ink-muted">Category</FieldLabel>
        <FieldDescription className="sr-only" />
        {/* A native select, so the category list needs no script of its own. */}
        <span className="relative inline-flex">
          <FieldControl
            render={<select />}
            value={category}
            // FieldControl types its props for an <input>; here it renders the <select>.
            onChange={(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
              const next = event.currentTarget.value;
              setCategory(next);
              void apply(next, period);
            }}
            className="min-w-[180px] cursor-pointer appearance-none rounded-full border-[1.5px] border-line-strong bg-surface py-2.5 pl-3.5 pr-10 text-md font-medium leading-none text-ink"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </FieldControl>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </Field>
      <Field className="flex flex-col gap-1.5">
        <FieldLabel render={<span />} className="text-xs font-semibold text-ink-muted">
          Period
        </FieldLabel>
        <FieldDescription className="sr-only" />
        <SegmentedControl
          value={period}
          onValueChange={(value) => {
            if (!value) return;
            setPeriod(value);
            void apply(category, value);
          }}
          className="inline-flex max-w-full flex-wrap rounded-full bg-surface-sunken p-1"
        >
          {/* The checked item carries its own fill, so the server-rendered page shows it before hydration. */}
          {PERIODS.map((p) => (
            <SegmentedControlItem
              key={p.value}
              value={p.value}
              className="cursor-pointer whitespace-nowrap rounded-full px-3.5 py-[9px] text-sm font-medium leading-none text-ink transition-colors data-[checked]:bg-primary data-[checked]:text-primary-on"
            >
              {p.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </Field>
    </div>
  );
}
