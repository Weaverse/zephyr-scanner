import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Toolbar, ToolbarButton, ToolbarLink } from "@ui-sdk/react/toolbar";
import { useState } from "react";
import { badgeEmbed } from "../lib/share";

interface Props {
  domain: string;
  score: number;
  grade: string;
  /** The id of the heading that names the share toolbar. */
  labelledBy?: string;
}

type CopyState = { key: "link" | "embed"; status: "copied" | "failed" };

// Fallback for when the async Clipboard API is unavailable or blocked
// (e.g. inside an iframe without the clipboard-write permission, an
// unfocused document, or a non-secure context). Uses a temporary
// textarea + execCommand, which still works under a user gesture.
function legacyCopy(text: string): boolean {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const BUTTON = "btn btn-secondary px-4 py-2.5 text-sm";

export default function ShareButtons({ domain, score, grade, labelledBy }: Props) {
  const [copied, setCopied] = useState<CopyState | null>(null);
  // The embed snippet is only rendered after a click. Server-rendered, its
  // escaped URLs were read by crawlers as links such as /scan/x.com&quot.
  const [showEmbed, setShowEmbed] = useState(false);

  const url = `https://isyourstoreagentready.com/scan/${domain}`;
  const tweet = `My Shopify store scored ${score}/100 on Agent Ready, the agent-readiness scanner for commerce.\n\nCheck yours: ${url}`;
  const embed = badgeEmbed(domain, grade, score);

  async function copy(text: string, key: "link" | "embed") {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = legacyCopy(text);
    if (!ok && key === "embed") setShowEmbed(true);
    setCopied({ key, status: ok ? "copied" : "failed" });
    setTimeout(() => setCopied(null), 2400);
  }

  function label(key: "link" | "embed", base: string): string {
    if (copied?.key !== key) return base;
    return copied.status === "copied" ? "Copied!" : "Press ⌘/Ctrl+C";
  }

  const copyIcon = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* One tab stop; the arrow keys move between the three actions. */}
      <Toolbar aria-labelledby={labelledBy} className="mt-1 flex flex-wrap gap-2">
        <ToolbarLink
          href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(tweet)}`}
          target="_blank"
          rel="noreferrer noopener"
          className="btn btn-ink px-4 py-2.5 text-sm"
        >
          Share on Twitter
        </ToolbarLink>
        <ToolbarButton type="button" onClick={() => copy(url, "link")} className={BUTTON}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
            <path d="M13.2 10.8a4 4 0 0 0-5.7 0l-3 3a4 4 0 1 0 5.7 5.7l1.3-1.3m-1.7-3.9a4 4 0 0 0 5.7 0l3-3a4 4 0 1 0-5.7-5.7L11.5 6.9" />
          </svg>
          <span>{label("link", "Copy link")}</span>
        </ToolbarButton>
        <ToolbarButton type="button" onClick={() => copy(embed, "embed")} className={BUTTON}>
          {copyIcon}
          <span>{label("embed", "Copy badge embed")}</span>
        </ToolbarButton>
      </Toolbar>
      <Collapsible open={showEmbed} onOpenChange={(open) => setShowEmbed(open)} className="text-sm">
        <CollapsibleTrigger className="cursor-pointer rounded-sm text-sm font-medium text-link underline underline-offset-[3px]">
          {showEmbed ? "Hide badge embed code" : "Show badge embed code"}
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <pre className="mt-3 whitespace-pre-wrap break-all rounded-md bg-code-bg px-4 py-3.5 font-mono text-[12.5px] leading-relaxed text-code-text">
            {embed}
          </pre>
        </CollapsiblePanel>
      </Collapsible>
      {/* The button's new label, read out without moving focus. */}
      <span role="status" className="sr-only">
        {copied ? (copied.status === "copied" ? "Copied!" : "Press ⌘/Ctrl+C") : ""}
      </span>
    </div>
  );
}
