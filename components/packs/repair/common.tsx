"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { DEFAULT_BRANDS, DEFAULT_STATUSES, DEVICE_TYPES, POWER, SERVICE_TYPES, TIME_SLOTS, WARRANTY, statusOf, partLabel, type JobPart, type JobView, type StatusDef } from "@/lib/packs/repair/shared";
import { SelectField } from "@/components/ui/select-field";

export type Tech = { id: string; name: string; technician: boolean; role?: string };
export type JobsResponse = { jobs: JobView[]; role: "manager" | "technician" | "sales"; technicians: Tech[] };

export const inp = "w-full h-10 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-indigo-500";
export const lbl = "block text-[13px] font-medium mb-1.5";
export const btn = "inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border bg-card text-sm font-medium hover:bg-muted disabled:opacity-60";
export const btnPrimary = "inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60";
export const rupees = (n: number) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const shortDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");

export async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, data: d as T } : { ok: false, error: (d as { error?: string }).error ?? "Something went wrong" };
  } catch { return { ok: false, error: "Couldn't reach the server" }; }
}

export function StatusChip({ status, size = "sm" }: { status: string; size?: "sm" | "md" }) {
  const s = statusOf(status, useRepairConfig().statuses);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-medium whitespace-nowrap ${size === "md" ? "text-sm px-2.5 py-1" : "text-[11px] px-2 py-0.5"}`}
      style={{ backgroundColor: `${s.color}1f`, color: s.color }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: s.color }} />{s.label}
    </span>
  );
}

/** Jobs list with reload, for the lead tab, the jobs page and the header badge. */
export function useJobs(query: string) {
  const [data, setData] = useState<JobsResponse | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const r = await api<JobsResponse>(`/api/repair/jobs?${query}`);
    if (r.ok) { setData(r.data); setError(""); } else setError(r.error);
  }, [query]);
  useEffect(() => { void load(); }, [load]);
  // Any repair change on the page (booking in, status) refreshes every list and badge showing jobs
  useEffect(() => { const h = () => { void load(); }; window.addEventListener("repair:changed", h); return () => window.removeEventListener("repair:changed", h); }, [load]);
  return { data, error, reload: load };
}

/** This business's own item types, brands and what it calls the item (Settings → Repair jobs); shared by every screen. */
/** "a laptop", "an AC", "an appliance" */
export const aOr = (word: string) => (/^[aeiou]/i.test(word) || /^[A-Z]{2}/.test(word) && /^[AEFHILMNORSX]/.test(word) ? "an" : "a");
export type RepairConfig = { deviceTypes: string[]; brands: string[]; brandsOnly: boolean; itemLabel: string; statuses: StatusDef[] };
const DEFAULT_CONFIG: RepairConfig = { deviceTypes: [...DEVICE_TYPES], brands: DEFAULT_BRANDS, brandsOnly: false, itemLabel: "Device", statuses: DEFAULT_STATUSES };
let configP: Promise<RepairConfig> | null = null;
export const reloadRepairConfig = () => { configP = null; };
export function useRepairConfig(): RepairConfig {
  const [c, setC] = useState<RepairConfig>(DEFAULT_CONFIG);
  useEffect(() => {
    configP ??= api<RepairConfig>("/api/repair/settings").then((r) => (r.ok && r.data.deviceTypes ? { ...DEFAULT_CONFIG, ...r.data } : DEFAULT_CONFIG));
    let on = true; void configP.then((x) => { if (on) setC(x); }); return () => { on = false; };
  }, []);
  return c;
}

/**
 * What to bill for some of a customer's items (rupees): each item's parts and services; with none, its estimate;
 * with neither, its diagnostic charges. Tagged with the job number when there are several.
 */
export function billableLines(jobs: JobView[], partsOf: (j: JobView) => JobPart[] = (j) => j.parts) {
  const lines: { description: string; qty: number; rate: number }[] = [];
  for (const j of jobs) {
    const ps = partsOf(j).filter((x) => x.name.trim());
    const tag = jobs.length > 1 ? ` (${j.code})` : "";
    for (const p of ps) lines.push({ description: `${partLabel(p)}${tag}`, qty: p.qty || 1, rate: p.rate });
    if (!ps.length && j.estimate) lines.push({ description: `Repair: ${[j.brand, j.model].filter(Boolean).join(" ") || j.deviceType} (${j.code})`, qty: 1, rate: j.estimate });
    if (j.diagCharge && !ps.length && !j.estimate) lines.push({ description: `Diagnostic charges: ${[j.brand, j.model].filter(Boolean).join(" ") || j.deviceType}${tag}`, qty: 1, rate: j.diagCharge });
  }
  const notes = jobs.map((j) => `Repair job ${j.code}: ${[j.brand, j.model].filter(Boolean).join(" ") || j.deviceType}${j.serial ? `, S/N ${j.serial}` : ""}`).join("\n");
  return { lines, notes, linkUrl: `/api/repair/jobs/link?ids=${jobs.map((j) => j.id).join(",")}` };
}
/** For the lead page's Quote / Invoice buttons: this customer's items not billed yet */
export async function unbilledFor(leadId: string) {
  const r = await api<JobsResponse>(`/api/repair/jobs?leadId=${leadId}&status=all`);
  const jobs = r.ok ? r.data.jobs.filter((j) => !j.invoice && j.status !== "cancelled") : [];
  return jobs.length ? billableLines(jobs) : null;
}

export const announceChange = () => window.dispatchEvent(new Event("repair:changed"));

export type JobDraft = {
  deviceType: string; brand: string; model: string; serial: string; issue: string; accessories: string; condition: string;
  warranty: string; technicianId: string; estimate: string; promisedAt: string;
  // Booking and intake ("1" = yes for the tick boxes)
  serviceType: string; slotDate: string; slot: string; urgent: string; power: string; liquid: string; physical: string; diagCharge: string; onsiteAgreed: string;
  errorMsg: string;
};
export const EMPTY_DRAFT: JobDraft = { deviceType: "", brand: "", model: "", serial: "", issue: "", accessories: "", condition: "", warranty: "none", technicianId: "", estimate: "", promisedAt: "",
  serviceType: "store", slotDate: "", slot: "", urgent: "", power: "", liquid: "", physical: "", diagCharge: "", onsiteAgreed: "", errorMsg: "" };

/** How the device reaches us, when, and what state it's in. Shared by "Book in a device" and the job page. */
export function IntakeFields({ v, set, disabled, idPrefix = "j" }: { v: JobDraft; set: (k: keyof JobDraft, val: string) => void; disabled?: boolean; idPrefix?: string }) {
  const f = (k: keyof JobDraft) => `${idPrefix}-${k}`;
  const tick = (k: keyof JobDraft, label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} className="w-4 h-4 accent-indigo-600" checked={v[k] === "1"} onChange={(e) => set(k, e.target.checked ? "1" : "")} /> {label}</label>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <div className="sm:col-span-2"><label htmlFor={f("serviceType")} className={lbl}>Service</label>
        <SelectField id={f("serviceType")} disabled={disabled} value={v.serviceType} onChange={(e) => set("serviceType", e.target.value)} className={inp}>
          {SERVICE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </SelectField></div>
      {v.serviceType !== "store" && (<>
        <div className="sm:col-span-2"><label htmlFor={f("slotDate")} className={lbl}>{v.serviceType === "pickup" ? "Pickup date" : "Visit date"}</label>
          <input id={f("slotDate")} type="date" disabled={disabled} value={v.slotDate} onChange={(e) => set("slotDate", e.target.value)} className={inp} /></div>
        <div className="sm:col-span-2"><label htmlFor={f("slot")} className={lbl}>Time slot</label>
          <SelectField id={f("slot")} disabled={disabled} value={v.slot} onChange={(e) => set("slot", e.target.value)} className={inp}>
            <option value="">Any time</option>{TIME_SLOTS.map((t) => <option key={t}>{t}</option>)}
          </SelectField></div>
      </>)}
      <div className="sm:col-span-2"><label htmlFor={f("power")} className={lbl}>Power</label>
        <SelectField id={f("power")} disabled={disabled} value={v.power} onChange={(e) => set("power", e.target.value)} className={inp}>
          {POWER.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </SelectField></div>
      <div className="sm:col-span-2"><label htmlFor={f("errorMsg")} className={lbl}>Error shown</label>
        <input id={f("errorMsg")} disabled={disabled} value={v.errorMsg} onChange={(e) => set("errorMsg", e.target.value)} placeholder="BIOS beep, 3 short" maxLength={300} className={inp} /></div>
      <div className="sm:col-span-6 flex flex-wrap gap-x-6 gap-y-2">
        {tick("urgent", "Urgent")}{tick("liquid", "Liquid damage")}{tick("physical", "Physical damage")}
        {v.serviceType === "onsite" && tick("onsiteAgreed", "Customer agreed to onsite checking charges")}
      </div>
    </div>
  );
}

/** The device + problem fields, shared by "Book in a device" and the job page. */
export function DeviceFields({ v, set, techs, disabled, idPrefix = "j" }: { v: JobDraft; set: (k: keyof JobDraft, val: string) => void; techs: Tech[]; disabled?: boolean; idPrefix?: string }) {
  const f = (k: keyof JobDraft) => `${idPrefix}-${k}`;
  const cfg = useRepairConfig();
  // Keep an old value that's no longer in the list, so editing a job doesn't change it silently
  const types = cfg.deviceTypes.includes(v.deviceType) || !v.deviceType ? cfg.deviceTypes : [v.deviceType, ...cfg.deviceTypes];
  // The essentials always show; warranty, accessories, condition, estimate and dates sit under "More details"
  const [more, setMore] = useState(false);
  const filled = [v.accessories, v.condition, v.estimate, v.promisedAt, v.warranty !== "none" ? "1" : ""].filter(Boolean).length;
  return (
    <div className="grid gap-4 sm:grid-cols-6">
      <div className="sm:col-span-2"><label htmlFor={f("deviceType")} className={lbl}>{cfg.itemLabel}</label>
        <SelectField id={f("deviceType")} disabled={disabled} value={v.deviceType || types[0]} onChange={(e) => set("deviceType", e.target.value)} className={inp}>
          {types.map((t) => <option key={t}>{t}</option>)}
        </SelectField></div>
      <div className="sm:col-span-2"><label htmlFor={f("brand")} className={lbl}>Brand</label>
        {cfg.brandsOnly && cfg.brands.length ? (
          <SelectField id={f("brand")} disabled={disabled} value={v.brand} onChange={(e) => set("brand", e.target.value)} className={inp}>
            <option value="">Pick a brand</option>
            {v.brand && !cfg.brands.includes(v.brand) && <option>{v.brand}</option>}
            {cfg.brands.map((b) => <option key={b}>{b}</option>)}
          </SelectField>
        ) : (<>
          <input id={f("brand")} disabled={disabled} list={`${idPrefix}-brands`} value={v.brand} onChange={(e) => set("brand", e.target.value)} placeholder={cfg.brands[0] ?? "Brand"} maxLength={60} className={inp} />
          <datalist id={`${idPrefix}-brands`}>{cfg.brands.map((b) => <option key={b} value={b} />)}</datalist>
        </>)}</div>
      <div className="sm:col-span-2"><label htmlFor={f("model")} className={lbl}>Model</label>
        <input id={f("model")} disabled={disabled} value={v.model} onChange={(e) => set("model", e.target.value)} placeholder="Model" maxLength={80} className={inp} /></div>
      <div className="sm:col-span-6"><label htmlFor={f("issue")} className={lbl}>Problem <span className="text-red-500">*</span></label>
        <textarea id={f("issue")} disabled={disabled} value={v.issue} onChange={(e) => set("issue", e.target.value)} rows={3} maxLength={2000}
          placeholder="What's wrong, in the customer's words" className={`${inp} h-auto py-2 resize-y`} /></div>
      <div className="sm:col-span-2"><label htmlFor={f("serial")} className={lbl}>Serial / service tag</label>
        <input id={f("serial")} disabled={disabled} value={v.serial} onChange={(e) => set("serial", e.target.value)} placeholder="Serial number" maxLength={80} className={inp} /></div>
      <div className="sm:col-span-2"><label htmlFor={f("diagCharge")} className={lbl}>Diagnostic charges (₹)</label>
        <input id={f("diagCharge")} disabled={disabled} inputMode="decimal" value={v.diagCharge} onChange={(e) => set("diagCharge", e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" className={`${inp} tabular-nums`} /></div>
      <div className="sm:col-span-2"><label htmlFor={f("technicianId")} className={lbl}>Technician</label>
        <SelectField id={f("technicianId")} disabled={disabled} value={v.technicianId} onChange={(e) => set("technicianId", e.target.value)} className={inp}>
          <option value="">Not given yet</option>
          {techs.map((t) => <option key={t.id} value={t.id}>{t.name}{t.role ? ` (${t.role})` : t.technician ? "" : " (manager)"}</option>)}
        </SelectField></div>
      <div className="sm:col-span-6">
        <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline">
          <ChevronDown className={`w-4 h-4 transition-transform ${more ? "" : "-rotate-90"}`} /> More details{filled ? ` · ${filled} filled` : ""}
          {!more && <span className="font-normal text-muted-foreground">(warranty, estimate, condition…)</span>}
        </button>
      </div>
      {more && (<>
        <div className="sm:col-span-3"><label htmlFor={f("warranty")} className={lbl}>Warranty</label>
          <SelectField id={f("warranty")} disabled={disabled} value={v.warranty} onChange={(e) => set("warranty", e.target.value)} className={inp}>
            {WARRANTY.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </SelectField></div>
        <div className="sm:col-span-3"><label htmlFor={f("accessories")} className={lbl}>Received with</label>
          <input id={f("accessories")} disabled={disabled} value={v.accessories} onChange={(e) => set("accessories", e.target.value)} placeholder="Accessories, cables, cover" maxLength={300} className={inp} /></div>
        <div className="sm:col-span-2"><label htmlFor={f("condition")} className={lbl}>Condition</label>
          <input id={f("condition")} disabled={disabled} value={v.condition} onChange={(e) => set("condition", e.target.value)} placeholder="Marks, damage, missing parts" maxLength={300} className={inp} /></div>
        <div className="sm:col-span-2"><label htmlFor={f("estimate")} className={lbl}>Estimate (₹)</label>
          <input id={f("estimate")} disabled={disabled} inputMode="decimal" value={v.estimate} onChange={(e) => set("estimate", e.target.value.replace(/[^\d.]/g, ""))} placeholder="2500" className={`${inp} tabular-nums`} /></div>
        <div className="sm:col-span-2"><label htmlFor={f("promisedAt")} className={lbl}>Promised by</label>
          <input id={f("promisedAt")} disabled={disabled} type="date" value={v.promisedAt} onChange={(e) => set("promisedAt", e.target.value)} className={inp} /></div>
      </>)}
    </div>
  );
}

export const draftOf = (j: JobView): JobDraft => ({
  deviceType: j.deviceType, brand: j.brand ?? "", model: j.model ?? "", serial: j.serial ?? "", issue: j.issue, accessories: j.accessories ?? "",
  condition: j.condition ?? "", warranty: j.warranty, technicianId: j.technicianId ?? "", estimate: j.estimate ? String(j.estimate) : "",
  promisedAt: j.promisedAt ? j.promisedAt.slice(0, 10) : "",
  serviceType: j.serviceType || "store", slotDate: j.slotDate ?? "", slot: j.slot ?? "", urgent: j.urgent ? "1" : "", power: j.power ?? "",
  liquid: j.liquid ? "1" : "", physical: j.physical ? "1" : "", diagCharge: j.diagCharge ? String(j.diagCharge) : "", onsiteAgreed: j.onsiteAgreed ? "1" : "",
  errorMsg: j.errorMsg ?? "",
});
export const bodyOf = (v: JobDraft) => ({
  ...v, estimate: Number(v.estimate) || 0, technicianId: v.technicianId || null,
  promisedAt: v.promisedAt ? new Date(`${v.promisedAt}T18:00:00`).toISOString() : null,
  urgent: v.urgent === "1", liquid: v.liquid === "1", physical: v.physical === "1", onsiteAgreed: v.onsiteAgreed === "1",
  diagCharge: Number(v.diagCharge) || 0, slotDate: v.slotDate || null, slot: v.slot || null,
});
export type { JobPart, JobView };
