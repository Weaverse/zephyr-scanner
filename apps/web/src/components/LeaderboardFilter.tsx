import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { useRef, useState } from "react";

// "All" has no category in the URL; the select needs a value for it.
const ALL = "all";

const CATEGORIES = [
  { value: ALL, label: "All" },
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
        <Select
          items={CATEGORIES}
          value={category || ALL}
          onValueChange={(value) => {
            const next = value === ALL || !value ? "" : String(value);
            setCategory(next);
            void apply(next, period);
          }}
        >
          <SelectTrigger className="inline-flex min-w-[180px] items-center justify-between gap-6 rounded-full border-[1.5px] border-line-strong bg-surface px-3.5 py-2.5 text-md font-medium leading-none text-ink">
            <SelectValue />
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-ink-muted" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </SelectTrigger>
          <SelectContent
            sideOffset={6}
            className="z-20 min-w-[max(var(--anchor-width),200px)] rounded-lg border border-line bg-surface p-1.5 shadow-lg outline-none"
          >
            {CATEGORIES.map((c) => (
              <SelectItem
                key={c.value}
                value={c.value}
                className="flex cursor-pointer items-center justify-between gap-6 rounded-[10px] px-3 py-2 text-md text-ink outline-none data-[highlighted]:bg-aqua-tint"
              >
                {c.label}
                <SelectItemIndicator className="text-primary">
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
                    <path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 0 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z" clipRule="evenodd" />
                  </svg>
                </SelectItemIndicator>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
