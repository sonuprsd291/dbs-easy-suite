"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ExternalLink, Loader2, MessageCircle, Send } from "lucide-react";
import { CopyButton, aiPost, useAiOn } from "@/components/ui/ai-box";

type Item = { kind: "lead" | "quote" | "invoice"; id: string; name: string; why: string; phone: string | null; href: string; draft: string | null; conversationId: string | null };
type Results = { sent: number; sentBefore: number; payDays: number | null; payDaysBefore: number | null };
type Data = { groups: { kind: Item["kind"]; total: number; items: Item[] }[]; results: Results | null };
const TITLE = { invoice: "Overdue invoices", lead: "Leads to follow up", quote: "Quotes without an answer" };
const NONE: Data = { groups: [], results: null };
const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-accent disabled:opacity-60";
const wa = (p: string) => { const n = p.replace(/\D/g, "").replace(/^0+/, ""); return n.length === 10 ? `91${n}` : n; };

/** Today and Billing: who to follow up with, each with a message to check and send. Shows `empty` instead without an AI model or when nothing is waiting. */
export function FollowUps({ kinds, onChanged, empty = null }: { kinds?: string; onChanged?: () => void; empty?: React.ReactNode }) {
  const on = useAiOn();
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState("");
  const [done, setDone] = useState<Record<string, "sent" | "skip">>({});
  const load = useCallback(() => { fetch(`/api/followups${kinds ? `?kinds=${kinds}` : ""}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => setData(j ?? NONE)).catch(() => setData(NONE)); }, [kinds]);
  useEffect(() => { if (on) load(); }, [on, load]);
  if (on && !data) return null;
  if (!on || !data?.groups.length) return empty;
  const r = data.results;
  return (
    <section className="rounded-xl border bg-card min-w-0" aria-labelledby="follow-ups">
      <div className="px-4 py-3 border-b">
        <h2 id="follow-ups" className="flex items-center gap-2 text-sm font-semibold"><Send className="w-4 h-4 text-indigo-600" /> Follow-ups to send</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Messages are written by AI. Check each one before you send it.</p>
        {r && (r.sent > 0 || r.payDays != null) && (
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">Last 30 days: {r.sent} sent ({r.sentBefore} in the 30 before){r.payDays != null && ` · invoices paid in ${r.payDays} days on average${r.payDaysBefore != null ? ` (${r.payDaysBefore} before)` : ""}`}</p>
        )}
      </div>
      {data.groups.map((g) => (
        <div key={g.kind}>
          <h3 className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground">{TITLE[g.kind]} · {g.total}</h3>
          <ul className="divide-y">
            {g.items.map((i) => {
              const key = `${i.kind}:${i.id}`;
              return (
                <li key={key} className="px-4">
                  <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? "" : key)} className="flex w-full items-center gap-3 py-2.5 text-left text-sm min-w-0">
                    <span className="min-w-0 flex-1"><span className={`block truncate font-medium ${done[key] ? "text-muted-foreground" : ""}`}>{i.name}</span><span className="block truncate text-xs text-muted-foreground">{i.why}</span></span>
                    <span className="shrink-0 text-xs text-muted-foreground">{done[key] === "sent" ? "Sent" : done[key] ? "Skipped today" : i.draft ? "Message ready" : ""}</span>
                    <ChevronDown className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform ${open === key ? "rotate-180" : ""}`} />
                  </button>
                  {open === key && <Row item={i} done={done[key]} onDone={(d) => { setDone((x) => ({ ...x, [key]: d })); if (d === "skip") setOpen(""); if (i.kind !== "lead" || d === "skip") onChanged?.(); }} onNext={() => { setOpen(""); onChanged?.(); }} />}
                </li>
              );
            })}
          </ul>
          {g.total > g.items.length && <p className="px-4 py-2 text-xs text-muted-foreground">Showing {g.items.length} of {g.total}. More appear as you finish these.</p>}
        </div>
      ))}
    </section>
  );
}

function Row({ item, done, onDone, onNext }: { item: Item; done?: "sent" | "skip"; onDone: (d: "sent" | "skip") => void; onNext: () => void }) {
  const [text, setText] = useState(item.draft ?? "");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [opened, setOpened] = useState(false);
  const post = <T,>(action: string) => aiPost<T>("/api/followups", { kind: item.kind, id: item.id, action });
  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); setErr(""); try { await f(); } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); } finally { setBusy(""); } };
  const write = () => run("write", async () => setText((await post<{ text: string }>("draft")).text));
  const mark = (a: "sent" | "skip") => run(a, async () => { await post(a); onDone(a); });
  const send = () => run("send", async () => {
    await post("check"); // they may have paid or been answered since this page loaded
    await aiPost("/api/whatsapp/send", { conversationId: item.conversationId, text });
    // The message has gone: show it as sent even if noting it fails
    try { await post("sent"); } finally { onDone("sent"); }
  });
  const next = (days: number | null) => run("next", async () => {
    const at = days ? new Date(Date.now() + days * 864e5) : null; at?.setHours(10, 0, 0, 0);
    const r = await fetch(`/api/leads/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nextFollowUpAt: at?.toISOString() ?? null }) }).catch(() => null);
    if (!r?.ok) throw new Error("Couldn't set the next follow-up. Try again.");
    onNext();
  });

  if (done === "sent") return item.kind === "lead" ? (
    <div className="pb-3 flex flex-wrap items-center gap-2 text-sm">
      <span>Follow up again?</span>
      <button type="button" className={btn} disabled={!!busy} onClick={() => next(3)}>In 3 days</button>
      <button type="button" className={btn} disabled={!!busy} onClick={() => next(7)}>In a week</button>
      <button type="button" className={btn} disabled={!!busy} onClick={() => next(null)}>No need</button>
      {err && <p role="alert" className="w-full text-xs text-red-600">{err}</p>}
    </div>
  ) : <p className="pb-3 text-sm text-muted-foreground">It comes back here in 3 days if nothing changes.</p>;
  if (done) return null;
  return (
    <div className="pb-3 space-y-2">
      {text || busy === "write" ? <textarea aria-label={`Message to ${item.name}`} rows={5} value={text} disabled={!!busy} onChange={(e) => setText(e.target.value)} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" /> : null}
      <div className="flex flex-wrap items-center gap-2">
        {!text.trim() ? (
          <button type="button" className={btn} disabled={!!busy} onClick={write}>{busy === "write" && <Loader2 className="w-4 h-4 animate-spin" />}{busy === "write" ? "Writing…" : "Write the message"}</button>
        ) : item.conversationId ? (
          <button type="button" disabled={!!busy} onClick={send} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"><Send className="w-4 h-4" />{busy === "send" ? "Sending…" : "Send on WhatsApp"}</button>
        ) : (
          <>
            {item.phone && <a href={`https://wa.me/${wa(item.phone)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" onClick={() => setOpened(true)} className={btn}><MessageCircle className="w-4 h-4 text-green-600" />Open in WhatsApp</a>}
            <CopyButton text={text} className="!h-9 !text-sm" />
            <button type="button" className={opened ? `${btn} border-indigo-600 text-indigo-700 dark:text-indigo-300` : btn} disabled={!!busy} onClick={() => mark("sent")}>I sent it</button>
          </>
        )}
        <button type="button" className={btn} disabled={!!busy} onClick={() => mark("skip")}>Skip today</button>
        <Link href={item.href} className="inline-flex h-9 items-center gap-1 px-1 text-sm text-muted-foreground hover:underline"><ExternalLink className="w-3.5 h-3.5" />Open</Link>
      </div>
      {err && <p role="alert" className="text-xs text-red-600">{err}</p>}
    </div>
  );
}
