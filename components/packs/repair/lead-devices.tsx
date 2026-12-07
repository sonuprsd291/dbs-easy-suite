"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, Plus, Wrench } from "lucide-react";
import { deviceName } from "@/lib/packs/repair/shared";
import type { SlotLead } from "@/components/packs/registry";
import { aOr, useRepairConfig, DeviceFields, IntakeFields, EMPTY_DRAFT, StatusChip, announceChange, api, bodyOf, btn, btnPrimary, rupees, shortDate, useJobs, type JobDraft, type JobView } from "./common";

/** Lead page → Devices tab: the customer's devices and "Book in a device". */
export function LeadDevicesTab({ lead, onChanged }: { lead: SlotLead; onChanged: () => void }) {
  const cfg = useRepairConfig();
  const lc = cfg.itemLabel.toLowerCase();
  const { data, error } = useJobs(`leadId=${encodeURIComponent(lead.id)}&status=all`);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<JobDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const canBook = data && data.role !== "technician";
  // Start with the device type the customer already gave (WhatsApp questions or the website form)
  async function startBooking() {
    setAdding(true);
    const r = await api<{ custom?: string | null; lead?: { custom?: string | null } }>(`/api/leads/${lead.id}`);
    if (!r.ok) return;
    let custom: Record<string, unknown> = {};
    try { custom = JSON.parse((r.data.lead?.custom ?? r.data.custom) || "{}"); } catch { /* none */ }
    const said = Object.values(custom).map((v) => String(v ?? "").trim().toLowerCase());
    const match = cfg.deviceTypes.find((t) => said.includes(t.toLowerCase()));
    if (match) setDraft((d) => (d.deviceType ? d : { ...d, deviceType: match }));
  }

  async function save() {
    if (!draft.issue.trim()) { setErr("Describe the problem"); document.getElementById("d-issue")?.focus(); return; }
    setSaving(true); setErr("");
    const r = await api<JobView>("/api/repair/jobs", { method: "POST", body: JSON.stringify({ ...bodyOf(draft), leadId: lead.id }) });
    setSaving(false);
    if (!r.ok) { setErr(r.error); return; }
    setAdding(false); setDraft(EMPTY_DRAFT); announceChange(); onChanged();
  }

  if (!data) return error ? <p className="text-sm text-red-600">{error}</p> : <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="skeleton h-16 rounded-xl" />)}</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-muted-foreground">{data.jobs.length ? `${data.jobs.length} ${lc}${data.jobs.length === 1 ? "" : "s"} from ${lead.name}` : "No devices booked in for this customer yet."}</p>
        {canBook && !adding && <button className={btnPrimary} onClick={() => void startBooking()}><Plus className="w-4 h-4" /> Book in {aOr(lc)} {lc}</button>}
      </div>

      {adding && (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="rounded-xl border bg-muted/20 p-4 space-y-4">
          <h3 className="font-semibold flex items-center gap-2"><Wrench className="w-4 h-4 text-indigo-600" /> Book in {aOr(lc)} {lc}</h3>
          <DeviceFields v={draft} set={(k, val) => setDraft((d) => ({ ...d, [k]: val }))} techs={data.technicians} idPrefix="d" />
          <details className="rounded-lg border px-3 py-2"><summary className="text-sm font-medium cursor-pointer">Intake details</summary><div className="pt-3"><IntakeFields v={draft} set={(k, val) => setDraft((d) => ({ ...d, [k]: val }))} idPrefix="di" /></div></details>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} onClick={() => { setAdding(false); setErr(""); }}>Cancel</button>
            <button type="submit" className={btnPrimary} disabled={saving}>{saving && <Loader2 className="w-4 h-4 animate-spin" />} Book in</button>
          </div>
        </form>
      )}

      <ul className="space-y-2">
        {data.jobs.map((j) => (
          <li key={j.id}>
            <Link href={`/crm/repair/${j.id}`} className="flex items-center gap-3 rounded-xl border px-4 py-3 hover:border-indigo-300 hover:bg-muted/30 min-w-0">
              <span className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 grid place-items-center shrink-0"><Wrench className="w-4 h-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 flex-wrap"><span className="font-semibold">{deviceName(j)}</span><span className="text-xs text-muted-foreground">{j.code}</span><StatusChip status={j.status} />{j.urgent && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-600 text-white">Urgent</span>}{j.invoice && <span className="text-[11px] text-muted-foreground">Invoice {j.invoice.number}{j.invoice.paid >= j.invoice.total ? " · paid" : ""}</span>}</span>
                <span className="block text-sm text-muted-foreground truncate">{j.issue}</span>
                <span className="block text-xs text-muted-foreground mt-0.5">
                  Received {shortDate(j.receivedAt)}{j.technicianName ? ` · ${j.technicianName}` : " · no technician yet"}{j.estimate ? ` · ${rupees(j.estimate)}` : ""}{j.promisedAt ? ` · promised ${shortDate(j.promisedAt)}` : ""}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Lead header badge: "2 devices in repair". */
export function LeadRepairBadge({ lead }: { lead: SlotLead }) {
  const lc = useRepairConfig().itemLabel.toLowerCase();
  const { data } = useJobs(`leadId=${encodeURIComponent(lead.id)}&status=open`);
  const n = data?.jobs.length ?? 0;
  if (!n) return null;
  const ready = data!.jobs.filter((j) => j.status === "ready").length;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-full ${ready ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300" : "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"}`}>
      <Wrench className="w-3 h-3" />{ready ? `${ready} ready for pickup` : `${n} ${lc}${n === 1 ? "" : "s"} in repair`}
    </span>
  );
}
