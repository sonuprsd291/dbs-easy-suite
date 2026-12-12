"use client";

/** Calendar settings: working hours (what booking pages offer) and the link that puts it on a phone's calendar. */
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, Copy, RefreshCw } from "lucide-react";
import type { Hours } from "@/lib/calendar-time";
import { DOW, Field, Notice, Page, Title, api, input, primary, small, useCalMeta, useConfirm } from "./shared";

const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function CalendarSettings() {
  const { meta } = useCalMeta();
  const [who, setWho] = useState("");
  const [hours, setHours] = useState<Hours | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (meta && !who) setWho(meta.me.id); }, [meta, who]);
  useEffect(() => { if (!who) return; setHours(null); void api<{ hours: Hours }>(`/api/cal/hours?userId=${who}`).then((r) => r.ok && setHours(r.data.hours)); }, [who]);

  const setDay = (d: number, w: { start: string; end: string }[]) => setHours((h) => h && { days: h.days.map((x, i) => (i === d ? w : x)) });
  async function save() {
    if (!hours) return;
    setBusy(true);
    const r = await api(`/api/cal/hours?userId=${who}`, { method: "PUT", body: JSON.stringify({ hours }) });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Working hours saved" } : { ok: false, text: r.data.error ?? "Couldn't save" });
  }

  return (
    <Page>
      <Title title="Calendar settings" />
      <section className="space-y-2">
        <p className="m-group-label">Working hours</p>
        {meta?.role === "manager" && meta.people.length > 1 && (
          <Field label="Whose"><select className={input} value={who} onChange={(e) => setWho(e.target.value)}>{meta.people.map((p) => <option key={p.id} value={p.id}>{p.id === meta.me.id ? `${p.name} (you)` : p.name}</option>)}</select></Field>
        )}
        {!hours ? <div className="phone-card h-80 animate-pulse" /> : (
          <div className="m-list">
            {ORDER.map((d) => {
              const w = hours.days[d], on = w.length > 0;
              return (
                <div key={d} className="m-row flex-wrap py-2">
                  <button type="button" role="switch" aria-checked={on} aria-label={`Working on ${DOW[d]}`} onClick={() => setDay(d, on ? [] : [{ start: "09:30", end: "18:30" }])} className="flex w-24 items-center gap-2.5 text-left font-semibold">
                    <span className={`grid size-6 place-items-center rounded-lg transition-colors ${on ? "bg-indigo-600 text-white" : "border border-border bg-card"}`}>{on && <Check className="w-4 h-4" strokeWidth={3} />}</span>{DOW[d]}
                  </button>
                  {on ? (
                    <span className="flex flex-1 items-center gap-2">
                      <input type="time" step={900} aria-label={`${DOW[d]} from`} className="h-10 min-w-0 flex-1 rounded-xl border border-border/70 bg-card px-2 text-[15px]" value={w[0].start} onChange={(e) => setDay(d, [{ ...w[0], start: e.target.value }, ...w.slice(1)])} />
                      <span className="text-muted-foreground">–</span>
                      <input type="time" step={900} aria-label={`${DOW[d]} to`} className="h-10 min-w-0 flex-1 rounded-xl border border-border/70 bg-card px-2 text-[15px]" value={w[0].end} onChange={(e) => setDay(d, [{ ...w[0], end: e.target.value }, ...w.slice(1)])} />
                    </span>
                  ) : <span className="flex-1 text-[15px] text-muted-foreground">Not working</span>}
                </div>
              );
            })}
          </div>
        )}
        <p className="px-1 text-xs text-muted-foreground">India time (IST). Booking pages only offer times inside these hours. HR holidays and approved leave are kept free automatically.</p>
        <button type="button" disabled={busy || !hours} onClick={save} className={`${primary} w-full md:w-auto`}>{busy ? "Saving…" : "Save working hours"}</button>
      </section>
      <FeedLink onMsg={setMsg} />
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

/** The private .ics link for Google, Apple or Outlook Calendar */
function FeedLink({ onMsg }: { onMsg: (m: { ok: boolean; text: string }) => void }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const { confirm, dialog } = useConfirm();
  const load = useCallback(() => { void fetch("/api/account/calendar", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setUrl(d.url)).catch(() => {}); }, []);
  useEffect(load, [load]);
  async function renew() {
    if (!(await confirm({ title: "Make a new link?", body: "Calendars using the old link stop updating until you add the new one.", action: "Make new link" }))) return;
    const r = await fetch("/api/account/calendar", { method: "POST" });
    if (r.ok) { setUrl((await r.json()).url); onMsg({ ok: true, text: "New link made" }); }
  }
  return (
    <section className="space-y-2">
      <p className="m-group-label">On your phone&apos;s calendar</p>
      <div className="phone-card space-y-3 p-4">
        <p className="flex items-start gap-2 text-[15px]"><CalendarDays className="mt-0.5 w-5 h-5 shrink-0 text-indigo-600" />Add this link to Google, Apple or Outlook Calendar to see your meetings (and CRM tasks) there. It refreshes every few hours.</p>
        {url ? (
          <div className="flex gap-2">
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Calendar link" className={`${input} min-w-0 flex-1 bg-muted/40 font-mono text-xs`} />
            <button type="button" aria-label="Copy link" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* select it instead */ } }} className={`${small} h-12 border border-border/70 bg-card`}>{copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}</button>
          </div>
        ) : <div className="h-12 animate-pulse rounded-2xl bg-muted" />}
        <div className="m-list">
          {[["Google Calendar", "Other calendars → + → From URL"], ["iPhone / Apple", "Settings → Calendar → Accounts → Add subscribed calendar"], ["Outlook", "Add calendar → Subscribe from web"]].map(([t, d]) => (
            <div key={t} className="m-row"><span className="flex-1 py-2"><span className="block font-medium">{t}</span><span className="block text-xs text-muted-foreground">{d}</span></span></div>
          ))}
        </div>
        <button type="button" onClick={renew} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"><RefreshCw className="w-3.5 h-3.5" /> Link leaked? Make a new one</button>
      </div>
      {dialog}
    </section>
  );
}
