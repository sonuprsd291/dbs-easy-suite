"use client";

/** Leave: requests to approve first, then who's away; managers can also record leave for someone. */
import { useCallback, useEffect, useState } from "react";
import { Check, Plane, Plus, X } from "lucide-react";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, dateRange, Empty, Field, Initials, input, Notice, Page, primary, Toggle, Title, todayIst, useHrMeta, type LeaveRow } from "./shared";

type F = "pending" | "approved" | "all";
const STATUS: Record<LeaveRow["status"], string> = {
  pending: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", approved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  rejected: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300", cancelled: "bg-muted text-muted-foreground",
};
const WORD: Record<LeaveRow["status"], string> = { pending: "Waiting", approved: "Approved", rejected: "Declined", cancelled: "Cancelled" };

export function HrLeave() {
  const [f, setF] = useState<F>("pending");
  const [rows, setRows] = useState<LeaveRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => { void api<{ leaves: LeaveRow[] }>(`/api/hr/leave${f === "all" ? "" : `?status=${f}`}`).then((r) => r.ok && setRows(r.data.leaves)); }, [f]);
  useEffect(() => { setRows(null); load(); }, [load]);
  usePhoneAction({ label: "Add leave", icon: Plus, onClick: () => setAdding(true) });

  async function decide(l: LeaveRow, status: "approved" | "rejected" | "cancelled") {
    const r = await api(`/api/hr/leave/${l.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    setMsg(r.ok ? { ok: true, text: `${l.name}: ${WORD[status].toLowerCase()}` } : { ok: false, text: r.data.error ?? "Couldn't save" });
    load();
  }

  return (
    <Page>
      <Title title="Leave" actions={<button type="button" onClick={() => setAdding(true)} className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> Add leave</button>} />
      <ChipRow label="Show" value={f} onChange={setF} items={[{ id: "pending", label: "To approve" }, { id: "approved", label: "Approved" }, { id: "all", label: "All" }]} />
      {!rows ? <div className="phone-card h-48 animate-pulse" /> : !rows.length ? (
        <Empty icon={Plane} title={f === "pending" ? "Nothing to approve" : "No leave here"} text={f === "pending" ? "When staff ask for leave from their phone, it shows up here." : undefined} />
      ) : (
        <ul className="space-y-2.5">
          {rows.map((l) => (
            <li key={l.id} className="phone-card p-3.5">
              <div className="flex items-start gap-3">
                <Initials name={l.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><p className="truncate text-[15px] font-semibold">{l.name}</p><span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[l.status]}`}>{WORD[l.status]}</span></div>
                  <p className="text-[13px] text-muted-foreground">{l.typeName} · {dateRange(l.fromDate, l.toDate, l.half)} · {l.days} day{l.days === 1 ? "" : "s"}</p>
                  {l.reason && <p className="mt-1 text-[13px]">“{l.reason}”</p>}
                </div>
              </div>
              {l.status === "pending" && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => decide(l, "rejected")} className="m-press flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-border/70 bg-card text-sm font-semibold"><X className="w-4 h-4" /> Decline</button>
                  <button type="button" onClick={() => decide(l, "approved")} className="m-press flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 text-sm font-semibold text-white"><Check className="w-4 h-4" strokeWidth={2.5} /> Approve</button>
                </div>
              )}
              {l.status === "approved" && l.toDate >= todayIst() && <button type="button" onClick={() => decide(l, "cancelled")} className="mt-2 text-[13px] font-semibold text-muted-foreground">Cancel this leave</button>}
            </li>
          ))}
        </ul>
      )}
      {adding && <AddLeave onClose={() => setAdding(false)} onDone={(t) => { setAdding(false); setMsg({ ok: true, text: t }); setF("approved"); load(); }} onError={(t) => setMsg({ ok: false, text: t })} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

/** Leave form, used by managers (for anyone) and in someone's own view (for themselves). */
export function LeaveForm({ types, people, onSubmit, busy }: { types: { id: string; name: string; left?: number | null }[]; people?: { id: string; name: string }[]; onSubmit: (b: Record<string, unknown>) => void; busy: boolean }) {
  const [employeeId, setEmp] = useState(people?.[0]?.id ?? "");
  const [typeId, setType] = useState(types[0]?.id ?? "");
  const [fromDate, setFrom] = useState(todayIst());
  const [toDate, setTo] = useState(todayIst());
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <form className="space-y-4 pb-2" onSubmit={(e) => { e.preventDefault(); onSubmit({ employeeId, typeId, fromDate, toDate: half ? fromDate : toDate, half, reason }); }}>
      {people && <Field label="Who"><select className={input} value={employeeId} onChange={(e) => setEmp(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kind of leave">
        {types.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={typeId === t.id} onClick={() => setType(t.id)}
            className={`m-press h-10 rounded-full px-4 text-sm font-semibold ${typeId === t.id ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/70 bg-card"}`}>
            {t.name}{t.left != null && <span className="ml-1 opacity-60">{t.left} left</span>}
          </button>
        ))}
      </div>
      <div className="m-list"><Toggle on={half} onChange={setHalf} label="Half day" /></div>
      <div className={`grid gap-3 ${half ? "grid-cols-1" : "grid-cols-2"}`}>
        <Field label={half ? "Day" : "From"}><input type="date" className={input} value={fromDate} onChange={(e) => { setFrom(e.target.value); if (e.target.value > toDate) setTo(e.target.value); }} /></Field>
        {!half && <Field label="To"><input type="date" className={input} value={toDate} min={fromDate} onChange={(e) => setTo(e.target.value)} /></Field>}
      </div>
      <Field label="Reason (optional)"><input className={input} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Family function" /></Field>
      <button type="submit" disabled={busy || !typeId || (!!people && !employeeId)} className={`${primary} w-full`}>{busy ? "Saving…" : people ? "Add leave" : "Ask for leave"}</button>
    </form>
  );
}

function AddLeave({ onClose, onDone, onError }: { onClose: () => void; onDone: (t: string) => void; onError: (t: string) => void }) {
  const { meta } = useHrMeta();
  const [busy, setBusy] = useState(false);
  return (
    <PhoneSheet title="Add leave" onClose={onClose}>
      {!meta ? <div className="h-40" /> : (
        <LeaveForm busy={busy} types={meta.settings.leaveTypes} people={meta.staff.filter((s) => s.status === "active")}
          onSubmit={async (b) => { setBusy(true); const r = await api("/api/hr/leave", { method: "POST", body: JSON.stringify(b) }); setBusy(false); if (r.ok) onDone("Leave added"); else onError(r.data.error ?? "Couldn't save"); }} />
      )}
    </PhoneSheet>
  );
}
