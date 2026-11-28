"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, Wrench } from "lucide-react";
import { JOB_STATUSES, OPEN_STATUSES } from "@/lib/packs/repair/shared";
import { WaTemplateSelect } from "@/components/settings/wa-template-select";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { StatusChip, api, btnPrimary, inp, lbl, reloadRepairConfig } from "./common";
import { DEFAULT_VALUES, MESSAGE_VALUES } from "@/lib/packs/repair/shared";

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

type Msg = { template: string; lang: string; params?: string[]; text?: string };
type Doc = { template: string; lang: string; auto: boolean };
type RS = { prefix: string; terms: string; warrantyDays: number; messages: Record<string, Msg>; deliveredStage: string; requirePayment: boolean;
  review: { template: string; lang: string }; reviewUrl: string; docs: { receipt: Doc; invoice: Doc; paid: Doc };
  itemLabel: string; deviceTypes: string[] | string; brands: string[] | string; brandsOnly: boolean };
const lines = (v: string[] | string) => (Array.isArray(v) ? v.join("\n") : v);

/** One status's WhatsApp: a template with a value for each {{n}}, or a plain message. */
function StatusMessage({ id, label, m, set }: { id: string; label: string; m: Msg | undefined; set: (m: Msg) => void }) {
  const [vars, setVars] = useState(0);
  const cur: Msg = m ?? { template: "", lang: "en" };
  const params = cur.params?.length ? cur.params : DEFAULT_VALUES;
  return (
    <div className="grid sm:grid-cols-[12rem_minmax(0,1fr)] gap-2 items-start border-b last:border-0 pb-3">
      <span className="text-sm pt-1.5"><StatusChip status={id} /></span>
      <div className="space-y-2 min-w-0">
        <WaTemplateSelect label={`Template for ${label}`} name={cur.template} language={cur.lang} onVars={setVars}
          onChange={(n, l) => set({ ...cur, template: n, lang: l })} />
        {cur.template && vars > 0 && (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: vars }, (_, i) => (
              <label key={i} className="flex items-center gap-1 text-xs">{`{{${i + 1}}}`}
                <select aria-label={`Value ${i + 1} for ${label}`} value={params[i] ?? ""} className="rounded-md border bg-background px-1.5 py-1 text-xs"
                  onChange={(e) => { const p = Array.from({ length: vars }, (_, j) => params[j] ?? DEFAULT_VALUES[j] ?? "name"); p[i] = e.target.value; set({ ...cur, params: p }); }}>
                  {MESSAGE_VALUES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select></label>
            ))}
          </div>
        )}
        {cur.template && (vars === 0 || !params.slice(0, vars).some((x) => x === "code" || x === "device")) && (
          <p className="text-xs text-amber-700 dark:text-amber-400">With two jobs for one customer, this message won&apos;t say which item it&apos;s about. Pick a template with Job number or Device in one of its values.</p>
        )}
        {!cur.template && (
          <input aria-label={`Plain message for ${label}`} value={cur.text ?? ""} onChange={(e) => set({ ...cur, text: e.target.value })} maxLength={1000}
            placeholder="Or a plain message, e.g. Hi {{name}}, your {{device}} is ready ({{code}})" className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm" />
        )}
      </div>
    </div>
  );
}

/** CRM settings → Repair jobs: numbering, warranty, the job sheet's terms, WhatsApp per status, and what delivery does. */
export function RepairSettingsCard() {
  const [v, setV] = useState<RS | null>(null);
  const [stages, setStages] = useState<{ id: string; name: string; type: string }[]>([]);
  useEffect(() => { fetch("/api/stages").then((r) => (r.ok ? r.json() : [])).then((s) => setStages(Array.isArray(s) ? s : [])).catch(() => {}); }, []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { void api<RS>("/api/repair/settings").then((r) => r.ok && setV({ ...r.data, messages: r.data.messages ?? {}, deliveredStage: r.data.deliveredStage ?? "", requirePayment: !!r.data.requirePayment })); }, []);
  const setDoc = (k: keyof RS["docs"], p: Partial<Doc>) => setV((x) => (x ? { ...x, docs: { ...x.docs, [k]: { ...x.docs[k], ...p } } } : x));
  if (!v) return <div className="skeleton h-48 rounded-xl" />;
  async function save() {
    setBusy(true); setMsg("");
    const r = await api("/api/repair/settings", { method: "POST", body: JSON.stringify(v) });
    setBusy(false); setMsg(r.ok ? "Saved" : r.error);
    if (r.ok) reloadRepairConfig();
  }
  return (
    <div className="rounded-xl border bg-card p-6 space-y-5">
      <div><h2 className="text-base font-semibold">Repair jobs</h2><p className="text-sm text-muted-foreground mt-0.5">Job numbers and what the printed job sheet says. Give people the Technician role in Team to send them repair work.</p></div>
      <EasyModeSection />
      <section className="space-y-3 rounded-lg border p-4">
        <div><h3 className="text-sm font-semibold">What you repair</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Your own lists, used on every job, form and receipt. A phone shop, an AC service centre and a laptop workshop each set theirs.</p></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><label htmlFor="r-label" className={lbl}>Call each item a</label>
            <input id="r-label" value={v.itemLabel} onChange={(e) => setV({ ...v, itemLabel: e.target.value })} maxLength={30} placeholder="Device" className={inp} />
            <p className="text-xs text-muted-foreground mt-1">Device, Product, Appliance, Vehicle…</p></div>
          <div><label htmlFor="r-types" className={lbl}>Types</label>
            <textarea id="r-types" rows={6} value={lines(v.deviceTypes)} onChange={(e) => setV({ ...v, deviceTypes: e.target.value })} placeholder={"Laptop\nPrinter\nDesktop"} className={`${inp} h-auto py-2`} />
            <p className="text-xs text-muted-foreground mt-1">One per line. The first is the default.</p></div>
          <div><label htmlFor="r-brands" className={lbl}>Brands</label>
            <textarea id="r-brands" rows={6} value={lines(v.brands)} onChange={(e) => setV({ ...v, brands: e.target.value })} placeholder={"Dell\nHP\nLenovo"} className={`${inp} h-auto py-2`} />
            <label className="flex items-center gap-2 text-xs mt-1"><input type="checkbox" className="accent-indigo-600" checked={v.brandsOnly} onChange={(e) => setV({ ...v, brandsOnly: e.target.checked })} /> Only these brands (otherwise they&apos;re suggestions)</label></div>
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="r-prefix" className={lbl}>Job number prefix</label><input id="r-prefix" value={v.prefix} onChange={(e) => setV({ ...v, prefix: e.target.value.toUpperCase() })} maxLength={8} className={inp} />
          <p className="text-xs text-muted-foreground mt-1">Jobs are numbered {v.prefix || "JOB"}-0001, {v.prefix || "JOB"}-0002…</p></div>
        <div><label htmlFor="r-warranty" className={lbl}>Repair warranty (days)</label><input id="r-warranty" inputMode="numeric" value={v.warrantyDays} onChange={(e) => setV({ ...v, warrantyDays: Number(e.target.value.replace(/\D/g, "")) || 0 })} className={inp} /></div>
        <div className="sm:col-span-2"><label htmlFor="r-terms" className={lbl}>Job sheet terms</label>
          <textarea id="r-terms" value={v.terms} onChange={(e) => setV({ ...v, terms: e.target.value })} rows={4} maxLength={2000} className={`${inp} h-auto py-2`} /></div>
      </div>

      <section className="space-y-3">
        <div><h3 className="text-sm font-semibold">WhatsApp the customer</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Several of one customer&apos;s items reaching the same status within a minute get one message (&quot;2 laptops: HP, Dell&quot;) and one receipt. For each status: an approved template (then pick what goes in each {"{{n}}"}), or a plain message, which WhatsApp only delivers within 24 hours of the customer&apos;s last message. Every status change also notifies the lead owner, the technician and the branch team in the app. Pickup and onsite jobs start at Technician assigned; store jobs start at Received.</p></div>
        <div className="space-y-3">
          {JOB_STATUSES.map((st) => <StatusMessage key={st.id} id={st.id} label={st.label} m={v.messages[st.id]} set={(m) => setV({ ...v, messages: { ...v.messages, [st.id]: m } })} />)}
        </div>
      </section>

      <section className="space-y-3">
        <div><h3 className="text-sm font-semibold">PDFs on WhatsApp</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Approved templates with a document header. The PDF goes in the header; {"{{1}}"} is the job or invoice number, {"{{2}}"} the first name, {"{{3}}"} the amount. A failed send is retried for a few minutes, then the lead gets a note. You can also send or resend from the job.</p></div>
        {([["receipt", "Device receipt", "Send when the device is received"], ["invoice", "Invoice", ""], ["paid", "Paid invoice", "Send when the invoice is fully paid"]] as const).map(([k, label, auto]) => (
          <div key={k} className="grid sm:grid-cols-[12rem_minmax(0,1fr)] gap-2 items-start">
            <span className="text-sm pt-1.5 font-medium">{label}</span>
            <div className="space-y-1.5">
              <WaTemplateSelect label={`${label} template`} name={v.docs[k].template} language={v.docs[k].lang} onChange={(n, l) => setDoc(k, { template: n, lang: l })} />
              {auto && <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="accent-indigo-600" checked={v.docs[k].auto} onChange={(e) => setDoc(k, { auto: e.target.checked })} /> {auto}</label>}
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <div><h3 className="text-sm font-semibold">Ask for a Google review</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Sent once when a device is delivered: {"{{1}}"} first name, {"{{2}}"} the review link of the lead&apos;s branch (Core settings → Branches), or this one. It waits until all the customer&apos;s items are delivered.</p></div>
        <WaTemplateSelect label="Review request template" name={v.review.template} language={v.review.lang} onChange={(n, l) => setV({ ...v, review: { template: n, lang: l } })} />
        <input aria-label="Default review link" value={v.reviewUrl} onChange={(e) => setV({ ...v, reviewUrl: e.target.value })} placeholder="https://g.page/r/…/review" className={inp} />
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

/** Easy mode: who gets the simple screens (fewer menu items, the essentials first, extras behind "More details"). */
function EasyModeSection() {
  const { easy } = usePublicConfig();
  const [roles, setRoles] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const cur = roles ?? easy?.repair ?? ["technician", "branch"];
  async function toggle(r: string, on: boolean) {
    const next = on ? [...new Set([...cur, r])] : cur.filter((x) => x !== r);
    setRoles(next); setSaved(false);
    const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "modules.easy.repair": JSON.stringify(next) }) }).catch(() => null);
    if (res?.ok) { refreshPublicConfig(); setSaved(true); }
  }
  return (
    <section className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20 p-4">
      <div><h3 className="text-sm font-semibold">Easy mode {saved && <span className="text-xs font-normal text-emerald-600">Saved</span>}</h3>
        <p className="text-xs text-muted-foreground mt-0.5">Simple screens for people in the field: only the menu items they use (Today, Pipeline, Repair jobs, Tasks, WhatsApp, Team Chat), the essential fields first and the rest behind &quot;More details&quot;, and no admin extras on the job page. Admins always see everything.</p></div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {([["technician", "Technicians"], ["branch", "Branch managers"], ["sales", "Sales"], ["manager", "Managers"]] as const).map(([r, label]) => (
          <label key={r} className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={cur.includes(r)} onChange={(e) => void toggle(r, e.target.checked)} /> {label}</label>
        ))}
      </div>
    </section>
  );
}
