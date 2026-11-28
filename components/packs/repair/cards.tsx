"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, Wrench } from "lucide-react";
import { JOB_STATUSES, OPEN_STATUSES } from "@/lib/packs/repair/shared";
import { WaTemplateSelect } from "@/components/settings/wa-template-select";
import { StatusChip, api, btnPrimary, inp, lbl } from "./common";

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

type RS = { prefix: string; terms: string; warrantyDays: number; messages: Record<string, { template: string; lang: string }>; deliveredStage: string; requirePayment: boolean };

/** CRM settings → Repair jobs: numbering, warranty, the job sheet's terms, WhatsApp per status, and what delivery does. */
export function RepairSettingsCard() {
  const [v, setV] = useState<RS | null>(null);
  const [stages, setStages] = useState<{ id: string; name: string; type: string }[]>([]);
  useEffect(() => { fetch("/api/stages").then((r) => (r.ok ? r.json() : [])).then((s) => setStages(Array.isArray(s) ? s : [])).catch(() => {}); }, []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { void api<RS>("/api/repair/settings").then((r) => r.ok && setV({ ...r.data, messages: r.data.messages ?? {}, deliveredStage: r.data.deliveredStage ?? "", requirePayment: !!r.data.requirePayment })); }, []);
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

      <section className="space-y-3">
        <div><h3 className="text-sm font-semibold">WhatsApp the customer</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Pick an approved template for each status you want to message about. Values: {"{{1}}"} first name, {"{{2}}"} job number, {"{{3}}"} device, {"{{4}}"} link (the job receipt; the invoice once there is one, at Ready and Delivered). Every job status change also notifies the lead owner, the technician and the branch team in the app.</p></div>
        <div className="space-y-3">
          {JOB_STATUSES.map((st) => (
            <div key={st.id} className="grid sm:grid-cols-[12rem_minmax(0,1fr)] gap-2 items-start">
              <span className="text-sm pt-1.5"><StatusChip status={st.id} /></span>
              <WaTemplateSelect label={`Template for ${st.label}`} name={v.messages[st.id]?.template ?? ""} language={v.messages[st.id]?.lang ?? "en"}
                onChange={(n, l) => setV({ ...v, messages: { ...v.messages, [st.id]: { template: n, lang: l } } })} />
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold">Delivery</h3>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={v.requirePayment} onChange={(e) => setV({ ...v, requirePayment: e.target.checked })} /> A job can&apos;t be marked delivered until it&apos;s paid (a paid invoice, or the payment mode on the job)</label>
        <div className="max-w-sm"><label htmlFor="r-stage" className={lbl}>When a device is delivered, move the lead to</label>
          <select id="r-stage" value={v.deliveredStage} onChange={(e) => setV({ ...v, deliveredStage: e.target.value })} className={inp}>
            <option value="">Leave the lead as it is</option>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}{s.type === "won" ? " (won)" : ""}</option>)}
          </select>
          <p className="text-xs text-muted-foreground mt-1">A won stage also sends the sale to Meta and Google, if they&apos;re connected.</p></div>
      </section>
      <div className="flex items-center gap-3"><button className={btnPrimary} onClick={save} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>{msg && <span className="text-sm text-muted-foreground">{msg}</span>}</div>
    </div>
  );
}
