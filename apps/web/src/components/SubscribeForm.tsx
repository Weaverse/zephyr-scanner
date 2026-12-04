import { Button } from "@ui-sdk/react/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useState } from "react";
import { API_BASE } from "../lib/api";

interface Props {
  domain: string;
}

type State =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; email: string }
  | { kind: "error"; message: string };

export default function SubscribeForm({ domain }: Props) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });

  async function submit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email.trim()) {
      setState({ kind: "error", message: "Please enter your email." });
      return;
    }
    setState({ kind: "submitting" });
    try {
      const res = await fetch(`${API_BASE}/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), domain }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setState({
          kind: "error",
          message: data.error ?? `Subscription failed (HTTP ${res.status})`,
        });
        return;
      }
      setState({ kind: "success", email: email.trim() });
    } catch (err) {
      setState({
        kind: "error",
        message: `Network error: ${(err as Error).message}`,
      });
    }
  }

  if (state.kind === "success") {
    return (
      <div className="rounded-lg bg-grade-a-tint px-4 py-3.5 text-sm text-grade-a-ink" role="status">
        <strong>You're in.</strong> We'll email <span className="font-mono">{state.email}</span>{" "}
        whenever {domain}'s agent-readiness score moves more than 5 points or a critical check flips.
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <p className="text-md text-ink-muted">
        Watch <span className="font-mono text-ink">{domain}</span>: we'll re-scan daily and email you when
        the score changes or a critical check flips.
      </p>
      <Field invalid={state.kind === "error" ? true : undefined}>
        <FieldLabel className="sr-only">Email address</FieldLabel>
        <FieldDescription className="sr-only" />
        <div className="mb-1 mt-2 flex flex-col gap-2 sm:flex-row">
          <Input
            type="email"
            required
            inputMode="email"
            autoComplete="email"
            placeholder="you@yourstore.com"
            value={email}
            onValueChange={(next) => setEmail(next)}
            className="min-w-0 flex-1 rounded-full border-[1.5px] border-line-strong bg-surface px-4 py-3 text-md leading-tight text-ink placeholder:text-ink-muted placeholder:opacity-100 data-[invalid]:border-grade-f"
            disabled={state.kind === "submitting"}
          />
          <Button type="submit" disabled={state.kind === "submitting"} className="btn btn-primary">
            {state.kind === "submitting" ? "Subscribing…" : "Watch this store →"}
          </Button>
        </div>
        {state.kind === "error" && (
          <FieldError match role="alert" className="text-sm font-semibold text-grade-f-ink">
            {state.message}
          </FieldError>
        )}
      </Field>
      <p className="text-xs text-ink-muted">
        Free. One email per change. Unsubscribe anytime.
      </p>
    </form>
  );
}
