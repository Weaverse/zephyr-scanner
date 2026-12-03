import { Button } from "@ui-sdk/react/button";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import { useEffect, useId, useState } from "react";
import { autoScanOnLoad, runScan, scanMessage } from "../lib/scan-client";

// Most scans take a few seconds; stop waiting after two minutes.
const SCAN_TIMEOUT_MS = 120_000;

interface Props {
  domain: string;
  /** Re-scan: skip the API's one-hour cache. */
  fresh: boolean;
  /** The store has no stored scan, so the page may start one as it loads. */
  autoStart: boolean;
}

type State =
  | { kind: "idle" }
  | { kind: "scanning"; startedAt: number }
  | { kind: "loading" }
  | { kind: "message"; text: string; error: boolean };

/**
 * The Scan now and Re-scan buttons. The scan runs from the visitor's browser
 * so the API's rate limit applies to each visitor; when it finishes, the page
 * loads again and shows the stored scan.
 */
export default function ScanButton({ domain, fresh, autoStart }: Props) {
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [elapsed, setElapsed] = useState(0);
  const statusId = useId();

  async function scan() {
    setState({ kind: "scanning", startedAt: Date.now() });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
    const outcome = await runScan(domain, { fresh, signal: controller.signal });
    clearTimeout(timer);
    if (outcome.kind === "done") {
      setState({ kind: "loading" });
      window.location.replace(`/scan/${encodeURIComponent(domain)}`);
      return;
    }
    setState({ kind: "message", text: scanMessage(outcome), error: outcome.kind === "failed" });
  }

  // Once, as the page loads.
  useEffect(() => {
    setHydrated(true);
    if (autoScanOnLoad(domain, autoStart)) void scan();
  }, []);

  useEffect(() => {
    if (state.kind !== "scanning") return;
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - state.startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [state]);

  const busy = state.kind === "scanning" || state.kind === "loading";
  return (
    <div>
      <Button
        type="button"
        onClick={() => void scan()}
        disabled={!hydrated || busy}
        className={fresh ? "btn btn-secondary w-full sm:w-auto" : "btn btn-primary w-full sm:w-auto"}
      >
        {busy ? <Spinner /> : fresh ? <RescanIcon /> : null}
        {busy ? "Scanning…" : fresh ? "Re-scan" : "Scan now"}
      </Button>
      {busy && (
        // Indeterminate: a scan reports no progress until it's stored.
        <Progress value={null} aria-labelledby={statusId} className="mt-4">
          <ProgressTrack className="h-1.5 overflow-hidden rounded-full bg-surface">
            <ProgressIndicator className="scan-progress h-full w-[38%] rounded-full bg-primary" />
          </ProgressTrack>
        </Progress>
      )}
      <div aria-live="polite" className="text-sm">
        {state.kind === "scanning" && (
          <p id={statusId} className="mt-2.5 text-ink">
            Scanning {domain}. Most scans take under 30 seconds.{" "}
            {/* Hidden from screen readers so the live region isn't read out every second. */}
            <span aria-hidden="true" className="tabular-nums">
              ({elapsed}s)
            </span>
          </p>
        )}
        {state.kind === "loading" && (
          <p id={statusId} className="mt-2.5 text-ink">
            Scan finished. Loading the results…
          </p>
        )}
        {state.kind === "message" && (
          <p className={state.error ? "mt-2.5 font-medium text-grade-f-ink" : "mt-2.5 font-medium text-grade-d-ink"}>
            {state.text}
          </p>
        )}
      </div>
    </div>
  );
}

function RescanIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16m0 5v-5h5" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 animate-spin" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth={2.5} className="opacity-25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />
    </svg>
  );
}
