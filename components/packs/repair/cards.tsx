"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, Wrench } from "lucide-react";
import { JOB_STATUSES, OPEN_STATUSES } from "@/lib/packs/repair/shared";
import { api, btnPrimary, inp, lbl } from "./common";

type Summary = { role: string; open: number; byStatus: Record<string, number>; overdue: number; unassigned: number; mine: number };

/** Home dashboard card: the workshop at a glance. */
export function RepairHomeCard() {
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => { void api<Summary>("/api/repair/summary").then((r) => r.ok && setS(r.data)); }, []);
  if (!s) return null;
  const tiles: [string, number, string][] = [
    ["Open jobs", s.open, ""],
    ["Ready for pickup", s.byStatus.ready ?? 0, s.byStatus.ready ? "text-green-600" : ""],
    ["Past promised date", s.overdue, s.overdue ? "text-red-600" : ""],
    [s.role === "technician" ? "Given to me" : "No technician yet", s.role === "technician" ? s.mine : s.unassigned, !s.role.startsWith("tech") && s.unassigned ? "text-amber-600" : ""],
  ];
  return (
    <section className="rounded-xl border bg-card p-4 space-y-3 min-w-0">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg grid place-items-center text-white shrink-0 bg-violet-600"><Wrench className="w-4 h-4" /></span>
        <h2 className="font-semibold mr-auto">Repair jobs</h2>
        <Link href="/crm/repair" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">Open <ArrowRight className="w-3 h-3" /></Link>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {tiles.map(([k, v, tone]) => <div key={k} className="rounded-lg bg-muted/50 px-3 py-2 min-w-0"><dt className="text-xs text-muted-foreground truncate">{k}</dt><dd className={`text-lg font-semibold tabular-nums ${tone}`}>{v}</dd></div>)}
      </dl>
      {s.open > 0 && (
        <div className="flex h-2 rounded-full overflow-hidden bg-muted" aria-label="Open jobs by status">
          {OPEN_STATUSES.filter((x) => s.byStatus[x]).map((x) => { const st = JOB_STATUSES.find((j) => j.id === x)!; return <span key={x} title={`${st.label}: ${s.byStatus[x]}`} style={{ flexGrow: s.byStatus[x], backgroundColor: st.color }} />; })}
        </div>
      )}
    </section>
  );
}

/** CRM settings → Repair jobs: numbering, warranty and the job sheet's terms. */
export function RepairSettingsCard() {
  const [v, setV] = useState<{ prefix: string; terms: string; warrantyDays: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { void api<{ prefix: string; terms: string; warrantyDays: number }>("/api/repair/settings").then((r) => r.ok && setV(r.data)); }, []);
  if (!v) return <div className="skeleton h-48 rounded-xl" />;
  async function save() {
    setBusy(true); setMsg("");
    const r = await api("/api/repair/settings", { method: "POST", body: JSON.stringify(v) });
    setBusy(false); setMsg(r.ok ? "Saved" : r.error);
  }
  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div><h2 className="text-base font-semibold">Repair jobs</h2><p className="text-sm text-muted-foreground mt-0.5">Job numbers and what the printed job sheet says. Give people the Technician role in Team to send them repair work.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="r-prefix" className={lbl}>Job number prefix</label><input id="r-prefix" value={v.prefix} onChange={(e) => setV({ ...v, prefix: e.target.value.toUpperCase() })} maxLength={8} className={inp} />
          <p className="text-xs text-muted-foreground mt-1">Jobs are numbered {v.prefix || "JOB"}-0001, {v.prefix || "JOB"}-0002…</p></div>
        <div><label htmlFor="r-warranty" className={lbl}>Repair warranty (days)</label><input id="r-warranty" inputMode="numeric" value={v.warrantyDays} onChange={(e) => setV({ ...v, warrantyDays: Number(e.target.value.replace(/\D/g, "")) || 0 })} className={inp} /></div>
        <div className="sm:col-span-2"><label htmlFor="r-terms" className={lbl}>Job sheet terms</label>
          <textarea id="r-terms" value={v.terms} onChange={(e) => setV({ ...v, terms: e.target.value })} rows={4} maxLength={2000} className={`${inp} h-auto py-2`} /></div>
      </div>
      <div className="flex items-center gap-3"><button className={btnPrimary} onClick={save} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>{msg && <span className="text-sm text-muted-foreground">{msg}</span>}</div>
    </div>
  );
}
