"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Mail, RefreshCw } from "lucide-react";
import type { EmailLogEntry, EmailStatus } from "@/lib/email-log";
import { SelectField } from "@/components/ui/select-field";

type Filters = { q: string; status: EmailStatus | "" };
type Page = { entries: EmailLogEntry[]; nextBefore: number | null };
const EMPTY: Filters = { q: "", status: "" };
const LABELS: Record<EmailStatus, string> = { accepted: "Accepted by mail server", partial: "Some recipients rejected", failed: "Failed" };
const STATUS_STYLE: Record<EmailStatus, string> = {
  accepted: "bg-green-500/10 text-green-700 dark:text-green-300",
  partial: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  failed: "bg-red-500/10 text-red-700 dark:text-red-300",
};
const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

export function EmailLogCard() {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState<Page | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);

  const load = useCallback(async (filters: Filters, before?: number) => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const params = new URLSearchParams({ q: filters.q, status: filters.status });
    if (before) params.set("before", String(before));
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/settings/email-log?${params}`, { signal: controller.signal, cache: "no-store" });
      if (!res.ok) throw new Error("Couldn't load the email log.");
      const data = await res.json() as Page;
      if (controller.signal.aborted) return;
      setPage(previous => ({
        entries: before ? [...(previous?.entries ?? []), ...data.entries] : data.entries,
        nextBefore: data.nextBefore,
      }));
    } catch {
      if (!controller.signal.aborted) setError("Couldn't load the email log. Try refreshing.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(EMPTY);
    return () => current.current?.abort();
  }, [load]);

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="email-log-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="email-log-title" className="flex items-center gap-2 text-base font-semibold"><Mail aria-hidden className="size-4 text-indigo-600 dark:text-indigo-300" /> Outgoing email log</h2>
          <p className="mt-1 text-sm text-muted-foreground">Review email attempts from this workspace over the last 30 days, up to 2,000 entries. Acceptance is reported by the mail server.</p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load(filters)}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50">
          <RefreshCw aria-hidden className={`size-4 ${busy ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]" onSubmit={event => {
        event.preventDefault();
        const next = { q: draft.q.trim(), status: draft.status };
        setFilters(next);
        setPage(null);
        void load(next);
      }}>
        <input type="search" aria-label="Search email log" placeholder="Search by subject or recipient" value={draft.q}
          onChange={event => setDraft(value => ({ ...value, q: event.target.value }))} maxLength={200}
          className="min-w-0 rounded-lg border bg-background px-3 py-2 text-sm" />
        <SelectField aria-label="Email status" value={draft.status}
          onChange={event => setDraft(value => ({ ...value, status: event.target.value as Filters["status"] }))}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          <option value="">All statuses</option>
          <option value="accepted">Accepted</option>
          <option value="partial">Partially accepted</option>
          <option value="failed">Failed</option>
        </SelectField>
        <button type="submit" disabled={busy} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50">Search</button>
      </form>

      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{error}</p>}
      {!page && busy && <p role="status" className="text-sm text-muted-foreground">Loading email attempts…</p>}
      {page && !busy && page.entries.length === 0 && <p className="rounded-lg border p-4 text-sm text-muted-foreground">
        {filters.q || filters.status ? "No email attempts match this search." : "Email attempts will appear here as the suite sends them."}
      </p>}
      {!!page?.entries.length && <ul className="divide-y rounded-lg border">
        {page.entries.map(entry => <li key={entry.id}>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-start gap-3 p-3 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{entry.subject || "(No subject)"}</p>
                <p className="truncate text-xs text-muted-foreground">{entry.to || entry.cc || entry.bcc || "No recipients recorded"}</p>
                <time dateTime={entry.createdAt} className="text-xs text-muted-foreground">{time.format(new Date(entry.createdAt))}</time>
              </div>
              <span className={`max-w-28 rounded-full px-2 py-1 text-center text-xs font-medium sm:max-w-none ${STATUS_STYLE[entry.status]}`}>{LABELS[entry.status]}</span>
              <ChevronDown aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
            </summary>
            <div className="space-y-2 px-3 pb-3">
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
                {([
                  ["To", entry.to], ["Cc", entry.cc], ["Bcc", entry.bcc],
                  ["Accepted", entry.accepted], ["Rejected", entry.rejected], ["Attachments", entry.attachments],
                ] as const).filter(([, value]) => value).map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="font-medium">{label}</dt><dd className="text-muted-foreground [overflow-wrap:anywhere]">{value}</dd>
                  </div>
                ))}
              </dl>
              {entry.preview && <div className="rounded-lg bg-muted/50 p-3 text-sm">
                <p className="mb-1 text-xs font-medium text-muted-foreground">Message preview</p>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.preview}</p>
              </div>}
              {entry.error && <p className="text-sm text-red-600 dark:text-red-300">{entry.error}</p>}
            </div>
          </details>
        </li>)}
      </ul>}
      {page?.nextBefore != null && <button type="button" disabled={busy}
        className="rounded-lg border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
        onClick={() => { if (page.nextBefore != null) void load(filters, page.nextBefore); }}>Load older emails</button>}
    </section>
  );
}
