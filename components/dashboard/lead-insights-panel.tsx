"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Flame, Link2, Loader2, Sparkles } from "lucide-react";
import { useAiOn } from "@/components/ui/ai-box";
import { useCurrentUser } from "@/components/auth/use-current-user";

type Insights = { createdAt: string; days: number; headline: string; working: string[]; problems: string[]; lostThemes: string[]; sources: string[]; team: string[]; actions: string[] };
type Discipline = {
  owners: { owner: string; open: number; overdue: number; waiting: number; quiet: number; never: number }[];
  examples: { id: string; name: string; owner: string; problem: string }[];
  hot: { id: string; name: string; temperature: string; nextStep: string; stage: string }[];
};

const card = "rounded-xl border bg-card p-4";
const btn = "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-accent disabled:opacity-60";

function Section({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  if (!items?.length) return null;
  return (
    <div>
      <p className={`text-xs font-semibold uppercase tracking-wide mb-1.5 ${tone}`}>{title}</p>
      <ul className="space-y-1 text-sm list-disc pl-4 marker:text-muted-foreground">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

/** Weekly AI sales report (for people who see all leads). */
function WeeklyInsights() {
  const ai = useAiOn();
  const [reports, setReports] = useState<Insights[] | null>(null);
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    fetch("/api/ai/insights").then(async (r) => { if (r.status === 403) { setAllowed(false); return; } const j = await r.json(); setReports(j.reports ?? []); }).catch(() => setReports([]));
  }, []);
  if (!allowed || !ai) return null;
  async function make(days: number) {
    setBusy(true); setErr("");
    const r = await fetch("/api/ai/insights", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : { error: "No connection" };
    if (r?.ok) { setReports((x) => [j as Insights, ...(x ?? [])]); setPick(0); } else setErr(j.error || "Failed");
    setBusy(false);
  }
  const r = reports?.[pick];
  return (
    <section id="insights" className={card}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />
        <h2 className="font-semibold mr-auto">AI sales insights</h2>
        {reports && reports.length > 1 && (
          <select aria-label="Report" value={pick} onChange={(e) => setPick(Number(e.target.value))} className="h-8 rounded-lg border bg-background px-2 text-xs">
            {reports.map((x, i) => <option key={x.createdAt} value={i}>{new Date(x.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · last {x.days} days</option>)}
          </select>
        )}
        {[7, 30].map((d) => <button key={d} type="button" className={btn} disabled={busy} onClick={() => make(d)}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}Analyse last {d} days</button>)}
      </div>
      {err && <p className="text-xs text-red-600 mb-2">{err}</p>}
      {!reports && <p className="text-sm text-muted-foreground">Loading…</p>}
      {reports && !r && <p className="text-sm text-muted-foreground">No report yet. A new one is made every Monday morning, or make one now. The AI reads your numbers and recent won and lost chats.</p>}
      {r && (
        <div className="space-y-4">
          <p className="text-base font-medium">{r.headline}</p>
          <div className="grid gap-4 md:grid-cols-2">
            <Section title="Do this next" items={r.actions} tone="text-indigo-700 dark:text-indigo-300" />
            <Section title="What's working" items={r.working} tone="text-green-700 dark:text-green-400" />
            <Section title="Problems" items={r.problems} tone="text-red-700 dark:text-red-400" />
            <Section title="Why deals are lost" items={r.lostThemes} tone="text-amber-700 dark:text-amber-400" />
            <Section title="Sources and campaigns" items={r.sources} tone="text-muted-foreground" />
            <Section title="Team" items={r.team} tone="text-muted-foreground" />
          </div>
          <p className="text-[11px] text-muted-foreground">Written by AI from your CRM data on {new Date(r.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. Check before acting.</p>
        </div>
      )}
    </section>
  );
}

/** Who needs following up, and the hottest leads by AI score. */
function FollowUps() {
  const [d, setD] = useState<Discipline | null>(null);
  useEffect(() => { fetch("/api/leads/discipline").then((r) => r.json()).then(setD).catch(() => {}); }, []);
  if (!d) return null;
  const tot = d.owners.reduce((a, o) => ({ overdue: a.overdue + o.overdue, waiting: a.waiting + o.waiting, quiet: a.quiet + o.quiet, never: a.never + o.never }), { overdue: 0, waiting: 0, quiet: 0, never: 0 });
  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <section className={`${card} lg:col-span-3`}>
        <div className="flex items-center gap-2 mb-3"><AlertTriangle className="w-4 h-4 text-amber-600" /><h2 className="font-semibold">Follow-up check</h2></div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
          {[["Waiting for our reply", tot.waiting, "text-red-600"], ["Follow-up overdue", tot.overdue, "text-amber-600"], ["No contact 7+ days", tot.quiet, "text-slate-600"], ["Never contacted", tot.never, "text-slate-600"]].map(([k, v, c]) => (
            <div key={k as string} className="rounded-lg border px-3 py-2"><p className="text-[11px] text-muted-foreground">{k}</p><p className={`text-xl font-semibold tabular-nums ${v ? c : ""}`}>{v}</p></div>
          ))}
        </div>
        {d.owners.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-muted-foreground text-left"><th className="py-1.5 font-medium">Owner</th><th className="font-medium text-right">Open</th><th className="font-medium text-right">Waiting</th><th className="font-medium text-right">Overdue</th><th className="font-medium text-right">Quiet 7d+</th><th className="font-medium text-right">Never</th></tr></thead>
              <tbody>{d.owners.map((o) => (
                <tr key={o.owner} className="border-t"><td className="py-1.5">{o.owner}</td><td className="text-right tabular-nums">{o.open}</td>
                  <td className={`text-right tabular-nums ${o.waiting ? "text-red-600 font-medium" : ""}`}>{o.waiting}</td><td className={`text-right tabular-nums ${o.overdue ? "text-amber-600 font-medium" : ""}`}>{o.overdue}</td>
                  <td className="text-right tabular-nums">{o.quiet}</td><td className="text-right tabular-nums">{o.never}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {d.examples.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {d.examples.slice(0, 8).map((e) => <li key={e.id} className="flex gap-2"><Link href={`/crm/leads/${e.id}`} className="font-medium hover:underline truncate">{e.name}</Link><span className="text-muted-foreground truncate">· {e.problem} · {e.owner}</span></li>)}
          </ul>
        )}
      </section>
      <section className={`${card} lg:col-span-2`}>
        <div className="flex items-center gap-2 mb-3"><Flame className="w-4 h-4 text-red-500" /><h2 className="font-semibold">Hottest leads</h2></div>
        {d.hot.length ? (
          <ul className="space-y-2.5">
            {d.hot.map((h) => (
              <li key={h.id} className="flex gap-3">
                <span className={`shrink-0 h-6 w-12 rounded-lg grid place-items-center text-xs font-semibold ${h.temperature === "hot" ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : h.temperature === "warm" ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300" : "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"}`}>{h.temperature === "hot" ? "Hot" : h.temperature === "warm" ? "Warm" : "Cold"}</span>
                <div className="min-w-0"><Link href={`/crm/leads/${h.id}`} className="font-medium hover:underline">{h.name}</Link><p className="text-xs text-muted-foreground line-clamp-2">{h.stage}{h.nextStep ? ` · ${h.nextStep}` : ""}</p></div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Open a lead and press “Analyse this lead” to see if it’s hot, warm or cold. The hottest show here first.</p>}
      </section>
    </div>
  );
}

/** Admins: a secret link that Google Sheets (IMPORTDATA) or Looker Studio reads, always up to date. */
function LiveData() {
  const me = useCurrentUser();
  const [st, setSt] = useState<{ active: boolean; createdAt: string | null } | null>(null);
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const admin = me.user?.role === "admin";
  useEffect(() => { if (admin) fetch("/api/leads/feed/token").then((r) => r.json()).then(setSt).catch(() => {}); }, [admin]);
  if (!admin || !st) return null;
  async function create() {
    if (st?.active && !confirm("Make a new link? The old one stops working.")) return;
    const j = await fetch("/api/leads/feed/token", { method: "POST" }).then((r) => r.json());
    setUrl(j.url); setSt({ active: true, createdAt: new Date().toISOString() });
  }
  async function revoke() {
    if (!confirm("Switch off the live link? Sheets using it stop updating.")) return;
    await fetch("/api/leads/feed/token", { method: "DELETE" }); setUrl(""); setSt({ active: false, createdAt: null });
  }
  const formula = url ? `=IMPORTDATA("${url}")` : "";
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Link2 className="w-4 h-4 text-muted-foreground" /><h2 className="font-semibold mr-auto">Live data for Google Sheets and Looker Studio</h2>
        <button type="button" className={btn} onClick={create}>{st.active ? "Make a new link" : "Create link"}</button>
        {st.active && <button type="button" className={`${btn} text-red-600`} onClick={revoke}>Switch off</button>}
      </div>
      <p className="text-sm text-muted-foreground">All leads with stage, owner, source, campaign, reply time, message counts and AI score, as a sheet that stays up to date. Anyone with the link can read it: keep it private.</p>
      {url && (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-medium">In Google Sheets, paste this into cell A1 (copy it now: it&apos;s shown only once):</p>
          <div className="flex gap-2"><input readOnly value={formula} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 h-9 rounded-lg border bg-background px-2 text-xs font-mono" />
            <button type="button" className={btn} onClick={() => { void navigator.clipboard?.writeText(formula).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copied ? "Copied" : "Copy"}</button></div>
          <p className="text-xs text-muted-foreground">Google refreshes it about every hour. For Looker Studio, connect that Sheet as the data source and build charts on it.</p>
        </div>
      )}
      {!url && st.active && st.createdAt && <p className="mt-2 text-xs text-muted-foreground">A link is active (made {new Date(st.createdAt).toLocaleDateString("en-IN")}). Make a new one if you lost it.</p>}
    </section>
  );
}

/** Dashboard: lead analysis (AI insights, follow-ups, hot leads, live data). */
export function LeadInsightsPanel() {
  return (
    <div className="space-y-4">
      <WeeklyInsights />
      <FollowUps />
      <LiveData />
    </div>
  );
}
