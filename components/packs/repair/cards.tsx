"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, Loader2, Plus, Trash2, Wrench } from "lucide-react";
import { REQUIRED_STATUSES, isOpen, type StatusDef } from "@/lib/packs/repair/shared";
import { WaTemplateSelect } from "@/components/settings/wa-template-select";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { api, btn, btnPrimary, inp, lbl, reloadRepairConfig, useRepairConfig } from "./common";
import { DEFAULT_DOC_VALUES, DOC_TEXT, DEFAULT_VALUES, DOC_VALUES, MESSAGE_VALUES } from "@/lib/packs/repair/shared";
import { SelectField } from "@/components/ui/select-field";

type Summary = { role: string; open: number; byStatus: Record<string, number>; overdue: number; unassigned: number; mine: number;
  today: { in: number; promised: number }; ready: number; due: number; dueInvoices: number; techLoad: { name: string; open: number }[] };

/** Phone Today, Repair pack on: the four workshop numbers that need someone now, each opening the matching jobs */
export function PhoneWorkshop() {
  const [s, setS] = useState<Summary | null>(null);
  const { statuses } = useRepairConfig();
  useEffect(() => { void api<Summary>("/api/repair/summary").then((r) => r.ok && setS(r.data)); }, []);
  const tech = s?.role === "technician";
  const waiting = s ? statuses.filter((x) => x.id === "approval" || x.id === "parts").reduce((t, x) => t + (s.byStatus[x.id] ?? 0), 0) : 0;
  const tiles = [
    { label: "Ready for pickup", n: s?.ready, href: "/crm/repair?status=ready", tone: "text-emerald-600 dark:text-emerald-400", hint: "call the customer" },
    { label: "Due today", n: s?.today.promised, href: "/crm/repair?status=today", tone: "", hint: `${s?.today.in ?? 0} booked in today` },
    { label: "Late", n: s?.overdue, href: "/crm/repair?status=late", tone: "text-red-600 dark:text-red-400", hint: "past promised date" },
    tech ? { label: "Given to me", n: s?.mine, href: "/crm/repair", tone: "", hint: "open jobs" }
      : { label: "No technician", n: s?.unassigned, href: "/crm/repair?tech=none", tone: "text-amber-600 dark:text-amber-400", hint: "give them to someone" },
  ];
  return (
    <section aria-label="Workshop" className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="m-group-label !p-0">Workshop</h2>
        <Link href="/crm/repair" className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">{s ? `${s.open} open` : ""} <ArrowRight className="inline w-3.5 h-3.5" /></Link>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="m-press phone-card p-3.5">
            <span className={`block font-heading text-[26px] font-extrabold leading-none tabular-nums ${t.n ? t.tone : "text-muted-foreground/60"}`}>{s ? t.n ?? 0 : "–"}</span>
            <span className="mt-1.5 block text-[13px] font-semibold">{t.label}</span>
            <span className="block truncate text-xs text-muted-foreground">{t.hint}</span>
          </Link>
        ))}
      </div>
      {waiting > 0 && <Link href="/crm/repair?status=waiting" className="m-press phone-card flex items-center gap-2 px-3.5 py-3 text-sm"><span className="size-2 rounded-full bg-amber-500" /><span className="flex-1">{waiting} waiting for approval or parts</span><ArrowRight className="w-4 h-4 text-muted-foreground" /></Link>}
    </section>
  );
}

/** Home dashboard: the workshop first thing — today's jobs, ready for pickup, money to collect, and who has how much. */
export function RepairHomeCard() {
  const [s, setS] = useState<Summary | null>(null);
  const { statuses, itemLabel } = useRepairConfig();
  useEffect(() => { void api<Summary>("/api/repair/summary").then((r) => r.ok && setS(r.data)); }, []);
  if (!s) return <div className="skeleton h-40 rounded-xl" />;
  const tech = s.role === "technician";
  const tiles: [string, string | number, string, string, string][] = [
    ["Today", s.today.in, `booked in · ${s.today.promised} due today`, "", "/crm/repair"],
    ["Ready for pickup", s.ready, "repaired, waiting for the customer", s.ready ? "text-green-600" : "", "/crm/repair"],
    tech ? ["Given to me", s.mine, "open jobs", "", "/crm/repair"] : ["Payments due", `₹${Math.round(s.due).toLocaleString("en-IN")}`, `${s.dueInvoices} invoice${s.dueInvoices === 1 ? "" : "s"} unpaid`, s.due ? "text-amber-600" : "", "/invoicing/invoices"],
    ["Past promised date", s.overdue, `of ${s.open} open`, s.overdue ? "text-red-600" : "", "/crm/repair"],
  ];
  const most = Math.max(1, ...s.techLoad.map((t) => t.open));
  return (
    <section className="rounded-xl border bg-card p-4 space-y-4 min-w-0">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg grid place-items-center text-white shrink-0 bg-violet-600"><Wrench className="w-4 h-4" /></span>
        <h2 className="font-semibold mr-auto">Workshop today</h2>
        <Link href="/crm/repair" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">All {itemLabel.toLowerCase()}s <ArrowRight className="w-3 h-3" /></Link>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {tiles.map(([k, v, sub, tone, href]) => (
          <Link key={k} href={href} className="rounded-lg bg-muted/50 hover:bg-muted px-3 py-2 min-w-0">
            <span className="block text-xs text-muted-foreground truncate">{k}</span>
            <span className={`block text-xl font-semibold tabular-nums ${tone}`}>{v}</span>
            <span className="block text-[11px] text-muted-foreground truncate">{sub}</span>
          </Link>
        ))}
      </div>
      {s.open > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Open jobs by status</p>
          <div className="flex h-2 rounded-full overflow-hidden bg-muted" aria-label="Open jobs by status">
            {statuses.filter((x) => isOpen(x.id, statuses) && s.byStatus[x.id]).map(({ id: x }) => { const st = statuses.find((j) => j.id === x)!; return <span key={x} title={`${st.label}: ${s.byStatus[x]}`} style={{ flexGrow: s.byStatus[x], backgroundColor: st.color }} />; })}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            {statuses.filter((x) => isOpen(x.id, statuses) && s.byStatus[x.id]).map((x) => <span key={x.id} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ backgroundColor: x.color }} />{x.label} {s.byStatus[x.id]}</span>)}
          </div>
        </div>
      )}
      {!tech && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Technician workload {s.unassigned > 0 && <span className="text-amber-600">· {s.unassigned} without a technician</span>}</p>
          {s.techLoad.length ? (
            <ul className="space-y-1">
              {s.techLoad.map((t) => (
                <li key={t.name} className="grid grid-cols-[8rem_minmax(0,1fr)_2rem] items-center gap-2 text-sm">
                  <span className="truncate">{t.name}</span>
                  <span className="h-2 rounded-full bg-muted overflow-hidden"><span className="block h-full rounded-full bg-violet-500" style={{ width: `${(t.open / most) * 100}%` }} /></span>
                  <span className="text-right tabular-nums text-muted-foreground">{t.open}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">No open jobs with a technician.</p>}
        </div>
      )}
    </section>
  );
}

type Msg = { template: string; lang: string; params?: string[]; text?: string };
type Doc = { template: string; lang: string; auto: boolean; params?: string[]; text?: string };
type RS = { statuses: StatusDef[]; prefix: string; terms: string; warrantyDays: number; messages: Record<string, Msg>; deliveredStage: string; requirePayment: boolean;
  review: { template: string; lang: string }; reviewUrl: string; docs: { receipt: Doc; invoice: Doc; paid: Doc };
  itemLabel: string; deviceTypes: string[] | string; brands: string[] | string; brandsOnly: boolean };
const lines = (v: string[] | string) => (Array.isArray(v) ? v.join("\n") : v);

/** One status's WhatsApp: a template with a value for each {{n}}, or a plain message. */
function StatusMessage({ label, color, m, set }: { id: string; label: string; color: string; m: Msg | undefined; set: (m: Msg) => void }) {
  const [vars, setVars] = useState(0);
  const cur: Msg = m ?? { template: "", lang: "en" };
  const params = cur.params?.length ? cur.params : DEFAULT_VALUES;
  return (
    <div className="grid sm:grid-cols-[12rem_minmax(0,1fr)] gap-2 items-start border-b last:border-0 pb-3">
      <span className="text-sm pt-1.5"><span className="inline-flex items-center gap-1.5 rounded-full font-medium text-[11px] px-2 py-0.5" style={{ backgroundColor: `${color}1f`, color }}><span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />{label}</span></span>
      <div className="space-y-2 min-w-0">
        <WaTemplateSelect label={`Template for ${label}`} name={cur.template} language={cur.lang} onVars={setVars}
          onChange={(n, l) => set({ ...cur, template: n, lang: l })} />
        {cur.template && vars > 0 && (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: vars }, (_, i) => (
              <label key={i} className="flex items-center gap-1 text-xs">{`{{${i + 1}}}`}
                <SelectField aria-label={`Value ${i + 1} for ${label}`} value={params[i] ?? ""} className="rounded-md border bg-background px-1.5 py-1 text-xs"
                  onChange={(e) => { const p = Array.from({ length: vars }, (_, j) => params[j] ?? DEFAULT_VALUES[j] ?? "name"); p[i] = e.target.value; set({ ...cur, params: p }); }}>
                  {MESSAGE_VALUES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </SelectField></label>
            ))}
          </div>
        )}
        {cur.template && (vars === 0 || !params.slice(0, vars).some((x) => x === "code" || x === "device")) && (
          <p className="text-xs text-amber-700 dark:text-amber-400">After 24 hours, with two jobs for one customer, this template won&apos;t say which item it&apos;s about (no Job number or Device in its values).</p>
        )}
        <input aria-label={`Plain message for ${label}`} value={cur.text ?? ""} onChange={(e) => set({ ...cur, text: e.target.value })} maxLength={1000}
          placeholder={cur.template ? "Message within 24 h (blank: the template's wording as plain text)" : "Message within 24 h, e.g. Hi {{name}}, your {{device}} is ready ({{code}})"} className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm" />
      </div>
    </div>
  );
}

/** Settings → Repair jobs: numbering, warranty, the job sheet's terms, WhatsApp per status, and what delivery does. */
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
      <StatusesSection list={v.statuses} stages={stages} set={(statuses) => setV({ ...v, statuses })} onPipeline={async () => {
        const r = await api<{ created: string[]; kept: string[] }>("/api/repair/settings", { method: "POST", body: JSON.stringify({ setupPipeline: true }) });
        if (!r.ok) return r.error;
        const [st, rs] = await Promise.all([fetch("/api/stages").then((x) => x.json()).catch(() => []), api<RS>("/api/repair/settings")]);
        if (Array.isArray(st)) setStages(st);
        if (rs.ok) setV((x) => (x ? { ...x, statuses: rs.data.statuses } : x));
        reloadRepairConfig();
        return `Done. ${r.data.created.length ? `Added ${r.data.created.join(", ")}.` : "All the stages were there already."}${r.data.kept.length ? ` Your other stages (${r.data.kept.join(", ")}) are kept after them; remove any you don't need in Pipeline settings.` : ""}`;
      }} />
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
            <label className="flex items-center gap-2 text-xs mt-1"><input type="checkbox" role="switch" className="switch" checked={v.brandsOnly} onChange={(e) => setV({ ...v, brandsOnly: e.target.checked })} /> Only these brands (otherwise they&apos;re suggestions)</label></div>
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
          <p className="text-xs text-muted-foreground mt-0.5">Several of one customer&apos;s items reaching the same status within a minute get one message (&quot;2 laptops: HP, Dell&quot;) and one receipt. Within 24 hours of the customer&apos;s last message it goes as a free, plain message (your text, or the template&apos;s wording if blank; values: {"{{name}} {{code}} {{device}} {{branch}} {{tech}} {{total}} {{link}} {{review}}"}). After that, the approved template is the fallback (pick what goes in each {"{{n}}"}); with no template nothing is sent. Every status change also notifies the lead owner, the technician and the branch team in the app. Pickup and onsite jobs start at Technician assigned; store jobs start at Received.</p></div>
        <div className="space-y-3">
          {v.statuses.filter((st) => st.on).map((st) => <StatusMessage key={st.id} id={st.id} label={st.label} color={st.color} m={v.messages[st.id]} set={(m) => setV({ ...v, messages: { ...v.messages, [st.id]: m } })} />)}
        </div>
      </section>

      <section className="space-y-3">
        <div><h3 className="text-sm font-semibold">PDFs on WhatsApp</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Within 24 hours of the customer&apos;s last message the PDF goes as a normal WhatsApp file with the message below (free). After that, the approved template with a document header is the fallback: the PDF goes in its header, and you pick what goes in each {"{{n}}"}. A failed send is retried for a few minutes, then the lead gets a note. You can also send or resend from the job.</p></div>
        {([["receipt", "Device receipt", "Send when the device is received"], ["invoice", "Invoice", ""], ["paid", "Paid invoice", "Send when the invoice is fully paid"]] as const).map(([k, label, auto]) => (
          <div key={k} className="grid sm:grid-cols-[12rem_minmax(0,1fr)] gap-2 items-start">
            <span className="text-sm pt-1.5 font-medium">{label}</span>
            <div className="space-y-1.5">
              <DocTemplate label={label} doc={v.docs[k]} set={(p) => setDoc(k, p)} />
              <input aria-label={`Message with the ${label.toLowerCase()} PDF when there's no template`} value={v.docs[k].text ?? ""} onChange={(e) => setDoc(k, { text: e.target.value })} maxLength={1000}
                placeholder={`Message with the PDF within 24 h: ${DOC_TEXT[k]}`} className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm" />
              {auto && <label className="flex items-center gap-2 text-xs"><input type="checkbox" role="switch" className="switch" checked={v.docs[k].auto} onChange={(e) => setDoc(k, { auto: e.target.checked })} /> {auto}</label>}
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <div><h3 className="text-sm font-semibold">Ask for a Google review</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Sent once when a device is delivered: {"{{1}}"} first name, {"{{2}}"} the review link of the lead&apos;s branch (Settings → Branches), or this one. It waits until all the customer&apos;s items are delivered.</p></div>
        <WaTemplateSelect label="Review request template" name={v.review.template} language={v.review.lang} onChange={(n, l) => setV({ ...v, review: { template: n, lang: l } })} />
        <input aria-label="Default review link" value={v.reviewUrl} onChange={(e) => setV({ ...v, reviewUrl: e.target.value })} placeholder="https://g.page/r/…/review" className={inp} />
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold">Delivery</h3>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" role="switch" className="switch" checked={v.requirePayment} onChange={(e) => setV({ ...v, requirePayment: e.target.checked })} /> A job can&apos;t be marked delivered until it&apos;s paid (a paid invoice, or the payment mode on the job)</label>

      </section>
      <div className="save-bar flex items-center gap-3"><button className={btnPrimary} onClick={save} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>{msg && <span className="text-sm text-muted-foreground">{msg}</span>}</div>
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

const KIND_NOTE: Record<string, string> = {
  booked: "only for visit and pickup bookings", picked: "only for pickups", out: "only for pickups",
  paid: "set by itself when the invoice is fully paid", delivered: "the last step", cancelled: "a way out at any step",
};

/**
 * The job statuses: rename, recolour, switch off, reorder, add your own steps, and pick the lead stage each one moves
 * the lead to. Received, Delivered and Returned unrepaired always stay on.
 */
function StatusesSection({ list, stages, set, onPipeline }: { list: StatusDef[]; stages: { id: string; name: string; type: string }[]; set: (l: StatusDef[]) => void; onPipeline: () => Promise<string> }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const upd = (i: number, p: Partial<StatusDef>) => set(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const fixed = (x: StatusDef) => x.kind === "delivered" || x.kind === "cancelled";
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length || fixed(list[i]) || fixed(list[j])) return;
    const n = [...list]; [n[i], n[j]] = [n[j], n[i]]; set(n);
  };
  const add = () => {
    const at = Math.max(0, list.findIndex((x) => x.kind === "ready"));
    const id = `c_${Math.random().toString(36).slice(2, 10)}`;
    set([...list.slice(0, at), { id, label: "New step", color: "#8b5cf6", hint: "", kind: "working", on: true, stage: null }, ...list.slice(at)]);
  };
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div><h3 className="text-sm font-semibold">Statuses</h3>
        <p className="text-xs text-muted-foreground mt-0.5">The steps a job goes through, in order. Rename them, switch off the ones you don&apos;t use, or add your own. Each step can move the lead to a pipeline stage: a lead sits at the stage of its least advanced open job, and moves to the delivered stage once everything is handed back.</p></div>
      <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/30 px-3 py-2.5 flex flex-wrap items-center gap-3 text-sm">
        <span className="mr-auto min-w-0 flex-1 basis-64">Pipeline like a service-centre ERP: New → Qualified → Device received → Repair in progress → Send invoice → Payment received → Delivered / Won, and Lost.</span>
        <button type="button" className={btn} disabled={busy} onClick={async () => { setBusy(true); setNote(await onPipeline()); setBusy(false); }}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Set it up</button>
        {note && <p role="status" className="basis-full text-xs text-muted-foreground">{note}</p>}
      </div>
      <ul className="divide-y rounded-lg border">
        {list.map((x, i) => (
          <li key={x.id} className={`grid grid-cols-[auto_minmax(0,1fr)] sm:grid-cols-[auto_minmax(0,1fr)_12rem_auto] gap-2 items-center px-3 py-2 ${x.on ? "" : "opacity-60"}`}>
            <input type="color" aria-label={`Colour of ${x.label}`} value={x.color} onChange={(e) => upd(i, { color: e.target.value })} className="w-7 h-7 rounded border bg-transparent p-0.5" />
            <div className="min-w-0 flex items-center gap-2">
              <input aria-label="Status name" value={x.label} maxLength={40} onChange={(e) => upd(i, { label: e.target.value })} className={`${inp} h-8`} />
              <label className="flex items-center gap-1.5 text-xs whitespace-nowrap" title={REQUIRED_STATUSES.includes(x.id) ? "Always on" : undefined}>
                <input type="checkbox" role="switch" className="switch" checked={x.on} disabled={REQUIRED_STATUSES.includes(x.id)} onChange={(e) => upd(i, { on: e.target.checked })} /> On</label>
            </div>
            <SelectField aria-label={`Lead stage for ${x.label}`} value={x.stage ?? ""} onChange={(e) => upd(i, { stage: e.target.value || null })} disabled={x.kind === "cancelled"} className={`${inp} h-8 col-span-2 sm:col-span-1`}>
              <option value="">{x.kind === "cancelled" ? "Lead stays" : "Lead: no change"}</option>
              {stages.map((s) => <option key={s.id} value={s.id}>Lead → {s.name}{s.type === "won" ? " (won)" : ""}</option>)}
            </SelectField>
            <div className="flex items-center gap-0.5 col-span-2 sm:col-span-1 justify-end">
              <button type="button" className="p-1.5 rounded hover:bg-muted disabled:opacity-30" aria-label={`Move ${x.label} up`} disabled={fixed(x) || i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" className="p-1.5 rounded hover:bg-muted disabled:opacity-30" aria-label={`Move ${x.label} down`} disabled={fixed(x) || fixed(list[i + 1] ?? x)} onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
              {x.id.startsWith("c_") && <button type="button" className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-red-600" aria-label={`Remove ${x.label}`} onClick={() => set(list.filter((_, j) => j !== i))}><Trash2 className="w-3.5 h-3.5" /></button>}
            </div>
            {KIND_NOTE[x.kind] && <p className="col-span-2 sm:col-span-4 -mt-1 pl-9 text-[11px] text-muted-foreground">{KIND_NOTE[x.kind]}</p>}
          </li>
        ))}
      </ul>
      <button type="button" className={btn} onClick={add}><Plus className="w-4 h-4" /> Add a step</button>
    </section>
  );
}

/** A PDF's template and what goes in each of its {{n}} */
function DocTemplate({ label, doc, set }: { label: string; doc: { template: string; lang: string; params?: string[] }; set: (p: { template?: string; lang?: string; params?: string[] }) => void }) {
  const [vars, setVars] = useState(0);
  const params = doc.params?.length ? doc.params : DEFAULT_DOC_VALUES;
  return (
    <>
      <WaTemplateSelect label={`${label} template`} name={doc.template} language={doc.lang} onVars={setVars} onChange={(n, l) => set({ template: n, lang: l })} />
      {doc.template && vars > 0 && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: vars }, (_, i) => (
            <label key={i} className="flex items-center gap-1 text-xs">{`{{${i + 1}}}`}
              <SelectField aria-label={`Value ${i + 1} for ${label}`} value={params[i] ?? ""} className="rounded-md border bg-background px-1.5 py-1 text-xs"
                onChange={(e) => { const p = Array.from({ length: vars }, (_, j) => params[j] ?? DEFAULT_DOC_VALUES[j] ?? "name"); p[i] = e.target.value; set({ params: p }); }}>
                {DOC_VALUES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </SelectField></label>
          ))}
        </div>
      )}
    </>
  );
}
