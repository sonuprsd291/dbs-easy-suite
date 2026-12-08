"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MapPin, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useTeam } from "@/components/auth/use-team";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { SelectField } from "@/components/ui/select-field";

type Details = Partial<Record<"displayName" | "address" | "phone" | "email" | "gstin" | "bankName" | "accountNo" | "ifsc" | "bankBranch" | "upi" | "upiQr" | "stamp" | "terms" | "reviewUrl" | "tagline" | "website" | "footer", string>>;
type Branch = { id: string; name: string; pins: string[]; members: string[]; supportName: string | null; supportPhone: string | null; leads: number; onlyField: string | null; onlyValue: string | null; details: Details };
type Field = { key: string; label: string; options?: string[] };

/** A picked image as a data: URL (kept small: receipts only need a QR or a stamp) */
function readImage(f: File | undefined, done: (url: string) => void, fail: (m: string) => void) {
  if (!f) return;
  if (!/^image\/(png|jpeg)$/.test(f.type)) return fail("Use a PNG or JPG image");
  if (f.size > 400_000) return fail("Keep the image under 400 KB");
  const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(f);
}
type Settings = { stageId: string | null; task: boolean; email: boolean; reassign: boolean; owner: "turns" | "branch"; defaultId: string | null };
type Stage = { id: string; name: string; type?: string };
const inp = "w-full h-10 rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
const btn = "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-sm font-medium hover:bg-muted disabled:opacity-60";
const btnP = "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60";

/**
 * Branches are part of Core, so every app can use them.
 * part="core" (Settings → Branches): the branches, who works there, their support contact and what they print.
 * part="crm" (Settings → Lead assignment, with the Repair Service pack): the PIN codes each branch covers and what
 * happens when a branch gets a lead. PIN routing is a lead assignment rule that comes with the pack.
 */
export function BranchesCard({ part = "core" }: { part?: "core" | "crm" }) {
  const team = useTeam();
  const { modules } = usePublicConfig();
  const routing = modules.includes("repair");
  const [list, setList] = useState<Branch[] | null>(null);
  const [cfg, setCfg] = useState<Settings | null>(null);
  const [stages, setStages] = useState<Stage[]>([]);
  const [edit, setEdit] = useState<Partial<Branch> & { pinsText?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [test, setTest] = useState("");
  const [testResult, setTestResult] = useState<string | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  useEffect(() => { if (part === "crm") fetch("/api/custom-fields").then((r) => (r.ok ? r.json() : [])).then((f) => setFields(Array.isArray(f) ? f : [])).catch(() => {}); }, [part]);

  const load = useCallback(async () => {
    const r = await fetch("/api/branches", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (r) { setList(r.branches); setCfg(r.settings); }
  }, []);
  useEffect(() => { void load(); if (part === "crm") fetch("/api/stages").then((r) => r.json()).then(setStages).catch(() => {}); }, [load, part]);
  useEffect(() => {
    const pin = test.replace(/\D/g, "");
    if (pin.length < 3) { setTestResult(null); return; }
    const t = setTimeout(async () => { const r = await fetch(`/api/branches?pin=${pin}`).then((x) => x.json()).catch(() => null); setTestResult(r?.branch ? r.branch.name : "No branch: the lead stays with the usual assignment rules"); }, 300);
    return () => clearTimeout(t);
  }, [test, list]);

  async function save() {
    if (!edit) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/branches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...edit, pins: edit.pinsText ?? edit.pins?.join(", ") ?? "" }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Could not save"); return; }
    setEdit(null); void load();
    setNote(d.moved ? `${d.moved} lead${d.moved === 1 ? "" : "s"} without a branch matched the PIN codes and went to their branch.` : "");
  }
  async function remove(b: Branch) {
    if (!window.confirm(`Delete ${b.name}? Its ${b.leads} lead(s) keep their owners but lose the branch.`)) return;
    await fetch(`/api/branches/${b.id}`, { method: "DELETE" }); void load();
  }
  async function saveCfg(patch: Partial<Settings>) {
    const next = { ...cfg!, ...patch }; setCfg(next);
    await fetch("/api/branches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: patch }) });
  }
  const nameOf = (id: string) => team.find((t) => t.id === id)?.name ?? "Former member";

  return (
    <div className="space-y-6">
      {note && <p role="status" className="text-sm rounded-lg bg-green-50 dark:bg-green-950/40 text-green-800 dark:text-green-300 px-3 py-2">{note}</p>}
      {part === "core" && <div className="rounded-xl border bg-card p-6 space-y-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="mr-auto"><h2 className="text-base font-semibold">Branches</h2>
            <p className="text-sm text-muted-foreground mt-0.5">Your outlets and who works there. Every app uses them: a lead can belong to a branch, people with the CRM role <b>Branch manager</b> see all their branch&apos;s leads, and each branch&apos;s details print on its receipts and invoices.{routing && <> Which PIN codes each branch covers is set in <a href="/crm/settings#assignment" className="text-indigo-600 hover:underline">Settings → Lead assignment</a>.</>}</p></div>
          <button className={btnP} onClick={() => { setEdit({ name: "", pinsText: "", members: [] }); setErr(""); }}><Plus className="w-4 h-4" /> Add branch</button>
        </div>

        {!list ? <div className="skeleton h-24 rounded-lg" /> : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">No branches yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {list.map((b) => (
              <li key={b.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <MapPin className="w-4 h-4 mt-0.5 text-indigo-600 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{b.name} <span className="text-xs font-normal text-muted-foreground">· {b.leads} lead{b.leads === 1 ? "" : "s"}</span></p>
                  <p className="text-xs text-muted-foreground">{b.members.length ? b.members.map(nameOf).join(", ") : "Nobody yet: leads stay unassigned"}{b.supportName ? ` · Support: ${b.supportName}${b.supportPhone ? ` ${b.supportPhone}` : ""}` : ""}</p>
                </div>
                <button className="p-1.5 rounded hover:bg-muted text-muted-foreground" aria-label={`Edit ${b.name}`} onClick={() => { setEdit({ ...b, pinsText: b.pins.join(", ") }); setErr(""); }}><Pencil className="w-4 h-4" /></button>
                <button className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-red-600" aria-label={`Delete ${b.name}`} onClick={() => remove(b)}><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
        {cfg && list && list.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="br-default" className="font-medium">Main branch</label>
            <SelectField id="br-default" className={`${inp} w-56`} value={cfg.defaultId ?? ""} onChange={(e) => saveCfg({ defaultId: e.target.value || null })}>
              <option value="">None</option>{list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </SelectField>
            <span className="text-xs text-muted-foreground">Its details print on receipts and invoices for leads with no branch.</span>
          </div>
        )}
      </div>}

      {part === "crm" && (
        <div className="rounded-xl border bg-card p-6 space-y-4">
          <div><h2 className="text-base font-semibold">Branch by PIN code</h2>
            <p className="text-sm text-muted-foreground mt-0.5">A new lead goes to the branch that covers its PIN code, and that branch&apos;s team takes it. Leads with no PIN, or a PIN no branch covers, follow the rules above. Add branches and their team in <a href="/crm/settings#pack:branches" className="text-indigo-600 hover:underline">Settings → Branches</a>.</p></div>
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 px-3 py-2">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input aria-label="Test a PIN code" value={test} onChange={(e) => setTest(e.target.value)} inputMode="numeric" placeholder="Test a PIN code, e.g. 110045" className="!bg-transparent !border-0 !shadow-none !p-0 text-sm outline-none flex-1 min-w-0" />
            {testResult && <span className="text-sm">→ <b>{testResult}</b></span>}
          </div>
          {!list ? <div className="skeleton h-24 rounded-lg" /> : list.length === 0 ? (
            <p className="text-sm text-muted-foreground">No branches yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {list.map((b) => (
                <li key={b.id} className="flex items-start gap-3 px-4 py-3">
                  <MapPin className="w-4 h-4 mt-0.5 text-indigo-600 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{b.name}</p>
                    <p className="text-xs text-muted-foreground break-words">PIN {b.pins.length ? b.pins.map((p) => p.includes("-") ? p : `${p}${"x".repeat(Math.max(0, 6 - p.length))}`).join(", ") : "none yet"}{b.onlyField ? ` · only when ${fields.find((f) => f.key === b.onlyField)?.label ?? b.onlyField} is ${b.onlyValue}` : ""}</p>
                  </div>
                  <button className="p-1.5 rounded hover:bg-muted text-muted-foreground" aria-label={`Edit PIN codes of ${b.name}`} onClick={() => { setEdit({ ...b, pinsText: b.pins.join(", ") }); setErr(""); }}><Pencil className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {part === "crm" && cfg && (
        <div className="rounded-xl border bg-card p-6 space-y-4">
          <div><h2 className="text-base font-semibold">When a branch gets a lead</h2><p className="text-sm text-muted-foreground mt-0.5">Happens for new leads with a known PIN, and when a lead moves to another branch.</p></div>
          <label className="flex items-center justify-between gap-3 text-sm"><span>Who owns the lead</span>
            <SelectField aria-label="Who owns the lead" className={`${inp} w-56`} value={cfg.owner} onChange={(e) => saveCfg({ owner: e.target.value as Settings["owner"] })}>
              <option value="turns">The branch team take turns</option>
              <option value="branch">The whole branch (no single owner)</option>
            </SelectField></label>
          {cfg.owner === "branch" && <p className="text-xs text-muted-foreground -mt-2">Everyone in the branch sees the lead and gets the alert until someone takes it.</p>}
          <label className="flex items-center justify-between gap-3 text-sm"><span>Move new leads to stage</span>
            <SelectField className={`${inp} w-56`} value={cfg.stageId ?? ""} onChange={(e) => saveCfg({ stageId: e.target.value || null })}>
              <option value="">Leave the stage as it is</option>
              {stages.filter((s) => s.type !== "won" && s.type !== "lost").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectField></label>
          {([["task", "Give the new owner a call task (due in 30 minutes)"], ["email", "Email the branch team (needs email set up)"], ["reassign", "When a lead changes branch, give it to the new branch's team"]] as const).map(([k, label]) => (
            <label key={k} className="flex items-center justify-between gap-3 text-sm"><span>{label}</span>
              <input type="checkbox" role="switch" className="switch" checked={cfg[k]} onChange={(e) => saveCfg({ [k]: e.target.checked })} /></label>
          ))}
          <p className="text-xs text-muted-foreground">Everyone in the branch also gets an in-app and push notification.</p>
        </div>
      )}

      {edit && (
        <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-4 overflow-y-auto" onClick={() => setEdit(null)}>
          <form role="dialog" aria-modal="true" aria-labelledby="br-title" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void save(); }} className="pop-in w-full max-w-lg rounded-2xl bg-card shadow-xl p-5 space-y-4 my-8">
            <div className="flex items-center"><h3 id="br-title" className="font-semibold mr-auto">{part === "crm" ? `PIN codes for ${edit.name}` : edit.id ? `Edit ${edit.name}` : "New branch"}</h3><button type="button" aria-label="Close" onClick={() => setEdit(null)} className="p-1 rounded hover:bg-muted"><X className="w-4 h-4" /></button></div>
{part === "core" && <>
            <div><label htmlFor="br-name" className="block text-[13px] font-medium mb-1.5">Name</label><input id="br-name" autoFocus value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Delhi" maxLength={60} className={inp} /></div>
</>}
            {part === "crm" && <>
            <div><label htmlFor="br-pins" className="block text-[13px] font-medium mb-1.5">PIN codes it covers</label>
              <textarea id="br-pins" value={edit.pinsText ?? ""} onChange={(e) => setEdit({ ...edit, pinsText: e.target.value })} rows={3} placeholder="110, 1220, 201301" className={`${inp} h-auto py-2`} />
              <p className="text-xs text-muted-foreground mt-1">Separate with commas: the first digits (&quot;110&quot; = every PIN starting 110), a full PIN, or a range like 400001-400104. The closest match wins.</p></div>
            <div><span className="block text-[13px] font-medium mb-1.5">Only for some leads <span className="font-normal text-muted-foreground">(optional)</span></span>
              <div className="flex gap-2">
                <SelectField aria-label="Only when field" value={edit.onlyField ?? ""} onChange={(e) => setEdit({ ...edit, onlyField: e.target.value || null, onlyValue: e.target.value ? edit.onlyValue ?? "" : null })} className={inp}>
                  <option value="">Every lead</option>
                  {fields.map((f) => <option key={f.key} value={f.key}>When {f.label} is…</option>)}
                </SelectField>
                {edit.onlyField && (fields.find((f) => f.key === edit.onlyField)?.options?.length
                  ? <SelectField aria-label="Value" value={edit.onlyValue ?? ""} onChange={(e) => setEdit({ ...edit, onlyValue: e.target.value })} className={inp}><option value="">Pick…</option>{fields.find((f) => f.key === edit.onlyField)!.options!.map((o) => <option key={o}>{o}</option>)}</SelectField>
                  : <input aria-label="Value" value={edit.onlyValue ?? ""} onChange={(e) => setEdit({ ...edit, onlyValue: e.target.value })} placeholder="Printer" className={inp} />)}
              </div>
              <p className="text-xs text-muted-foreground mt-1">E.g. a printer branch that shares PINs with the laptop branches: leads with Device = Printer go here, the rest go to the usual branch.</p></div>
            </>}
            {part === "core" && <>
            <fieldset><legend className="block text-[13px] font-medium mb-1.5">Team</legend>
              <div className="max-h-48 overflow-y-auto rounded-lg border divide-y">
                {team.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 px-3 py-2 text-sm"><input type="checkbox" checked={edit.members?.includes(t.id) ?? false}
                    onChange={(e) => setEdit({ ...edit, members: e.target.checked ? [...(edit.members ?? []), t.id] : (edit.members ?? []).filter((m) => m !== t.id) })} /> {t.name}</label>
                ))}
              </div></fieldset>
            <div className="grid grid-cols-2 gap-3">
              <div><label htmlFor="br-sname" className="block text-[13px] font-medium mb-1.5">Support person</label><input id="br-sname" value={edit.supportName ?? ""} onChange={(e) => setEdit({ ...edit, supportName: e.target.value })} placeholder="Amit" className={inp} /></div>
              <div><label htmlFor="br-sphone" className="block text-[13px] font-medium mb-1.5">Support phone</label><input id="br-sphone" type="tel" value={edit.supportPhone ?? ""} onChange={(e) => setEdit({ ...edit, supportPhone: e.target.value })} placeholder="+91 98xxxxxx" className={inp} /></div>
            </div>
            <p className="text-xs text-muted-foreground -mt-2">Shared with customers by the WhatsApp question flow.</p>
            <details className="rounded-lg border px-3 py-2">
              <summary className="text-sm font-medium cursor-pointer">Receipts and invoices <span className="font-normal text-muted-foreground">(optional: what this branch prints)</span></summary>
              <div className="grid grid-cols-2 gap-3 pt-3">
                {([["displayName", "Business name", "Sharma Repairs", 2], ["tagline", "Line under the name", "Phone & appliance repairs", 2], ["address", "Address", "", 2], ["phone", "Phone", "", 1], ["email", "Email", "", 1], ["website", "Website", "www.example.com", 1], ["gstin", "GSTIN", "", 1], ["upi", "UPI ID", "name@bank", 1],
                  ["bankName", "Bank", "", 1], ["accountNo", "Account no.", "", 1], ["ifsc", "IFSC", "", 1], ["bankBranch", "Bank branch", "", 1], ["reviewUrl", "Google review link", "https://g.page/r/…/review", 2], ["footer", "Closing line (bottom of every page)", "We work in: Delhi NCR | Mumbai | Pune", 2]] as const).map(([k, label, ph, span]) => (
                  <div key={k} className={span === 2 ? "col-span-2" : ""}><label htmlFor={`brd-${k}`} className="block text-[13px] font-medium mb-1.5">{label}</label>
                    {k === "address" || k === "footer" ? <textarea id={`brd-${k}`} rows={2} value={edit.details?.[k] ?? ""} onChange={(e) => setEdit({ ...edit, details: { ...edit.details, [k]: e.target.value } })} className={`${inp} h-auto py-2`} />
                      : <input id={`brd-${k}`} value={edit.details?.[k] ?? ""} placeholder={ph} onChange={(e) => setEdit({ ...edit, details: { ...edit.details, [k]: e.target.value } })} className={inp} />}</div>
                ))}
                {(["upiQr", "stamp"] as const).map((k) => (
                  <div key={k}><span className="block text-[13px] font-medium mb-1.5">{k === "upiQr" ? "UPI QR code" : "Stamp / signature"}</span>
                    <div className="flex items-center gap-2">
                      {edit.details?.[k] && <img src={edit.details[k]} alt="" className="h-12 w-12 object-contain rounded border bg-white" />}
                      <label className={`${btn} cursor-pointer`}>{edit.details?.[k] ? "Replace" : "Add"}<input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => readImage(e.target.files?.[0], (url) => setEdit({ ...edit, details: { ...edit.details, [k]: url } }), setErr)} /></label>
                      {edit.details?.[k] && <button type="button" className="text-xs text-muted-foreground hover:text-red-600" onClick={() => setEdit({ ...edit, details: { ...edit.details, [k]: "" } })}>Remove</button>}
                    </div></div>
                ))}
                <div className="col-span-2"><label htmlFor="brd-terms" className="block text-[13px] font-medium mb-1.5">Terms</label>
                  <textarea id="brd-terms" rows={3} value={edit.details?.terms ?? ""} onChange={(e) => setEdit({ ...edit, details: { ...edit.details, terms: e.target.value } })} className={`${inp} h-auto py-2`} /></div>
              </div>
              <p className="text-xs text-muted-foreground pt-2">Empty fields use your business details from Invoicing settings.</p>
            </details>
            </>}
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            <div className="flex justify-end gap-2"><button type="button" className={btn} onClick={() => setEdit(null)}>Cancel</button><button className={btnP} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
