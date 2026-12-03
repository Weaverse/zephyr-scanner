import { Button } from "@ui-sdk/react/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useEffect, useState } from "react";
import { requestAutoScan } from "../lib/scan-client";

const STORAGE_KEY = "agent-ready:last-scan";

export default function ScanInput() {
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hydrate from localStorage on mount. We don't set this as the initial
  // useState value because that would run server-side (Astro SSR) where
  // localStorage doesn't exist — and React's hydration would then mismatch.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setValue(saved);
    } catch {
      // localStorage may be disabled (private mode, embed in iframe with
      // partitioned storage, etc) — silently fall back to empty input.
    }
  }, []);

  function submit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const trimmed = value.trim();
    if (!trimmed) {
      setError("Please enter a URL.");
      return;
    }
    let domain: string;
    try {
      const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
      domain = url.hostname;
    } catch {
      setError("That doesn't look like a valid URL.");
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, domain);
    } catch {
      // ignore — same caveats as above
    }
    setLoading(true);
    // Result pages only show stored scans. This flag tells the page to start
    // a scan in the browser when the store has none, so a shared link or a
    // crawler visiting the same URL never starts one.
    requestAutoScan(domain);
    window.location.assign(`/scan/${encodeURIComponent(domain)}`);
  }

  // The scan bar: a white pill with a Galaxy Blue edge on Aqua Splash. On
  // phones the field sits above a full-width Scan now button.
  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-[680px]">
      <Field invalid={error ? true : undefined}>
        <FieldLabel className="sr-only">Store URL to scan</FieldLabel>
        <FieldDescription className="sr-only" />
        <div className="flex flex-col gap-2 rounded-[24px] border-[1.5px] border-primary bg-surface p-2 shadow-lg focus-within:outline focus-within:outline-2 focus-within:outline-offset-[3px] focus-within:outline-focus sm:flex-row sm:rounded-full">
          <div className="relative flex flex-1 items-center">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.7}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none absolute left-[18px] h-5 w-5 text-primary"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
            </svg>
            <Input
              type="text"
              placeholder="https://yourstore.com"
              value={value}
              onValueChange={(next) => setValue(next)}
              className="w-full rounded-full border-0 bg-transparent py-3.5 pl-[50px] pr-4 text-[17px] leading-tight text-ink placeholder:text-ink-muted placeholder:opacity-100 focus:outline-none focus-visible:outline-none"
              autoComplete="url"
            />
          </div>
          <Button type="submit" disabled={loading} className="btn btn-primary btn-lg w-full sm:w-auto">
            {loading ? (
              "Scanning…"
            ) : (
              <>
                Scan now
                <span aria-hidden="true">→</span>
              </>
            )}
          </Button>
        </div>
        {error && (
          <FieldError
            match
            role="alert"
            className="mt-3 inline-block rounded-full bg-surface px-3 py-1 text-sm font-semibold text-grade-f-ink"
          >
            {error}
          </FieldError>
        )}
      </Field>
    </form>
  );
}
