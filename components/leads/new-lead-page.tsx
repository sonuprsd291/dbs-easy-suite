"use client";

import { EnquiryAi } from "@/components/leads/enquiry-ai";
import { w } from "@/lib/words";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, Briefcase, Building2, CalendarClock, ChevronDown, IndianRupee, Loader2, Mail, MapPin, Megaphone,
  MessageSquareText, Phone, Plus, SlidersHorizontal, Tag, User, UserRound, X,
} from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { Dropdown } from "@/components/ui/dropdown";
import { DateTimeField } from "@/components/ui/datetime-field";
import { CustomFieldInput, useCustomFields } from "@/components/custom-fields/custom-field-input";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useTeam } from "@/components/auth/use-team";
import { SOURCE_OPTIONS } from "@/lib/lead-fields";
import { toast } from "@/lib/toast";
import { SelectField } from "@/components/ui/select-field";

type Stage = { id: string; name: string; color: string; type?: string };
type Dupe = { id: string; name: string; company: string | null; phone: string | null; email: string | null; stage: string; createdAt: string };
type Entry = { v: string; label: string };

const LABELS = ["Personal", "Business", "Home", "Other"];
const STATES = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry"];
const TRACKING: [string, string, string][] = [
  ["utmSource", "UTM source", "facebook"], ["utmMedium", "UTM medium", "cpc"], ["utmCampaign", "UTM campaign", "diwali_offer"],
  ["utmContent", "UTM content", "video_ad_1"], ["utmTerm", "UTM term", "crm software"], ["formName", "Form / campaign form name", "Contact us"],
  ["landingPage", "Landing page", "https://…"], ["referrer", "Referrer", "https://google.com"],
];

const EMPTY = {
  name: "", company: "", phone: "", phoneLabel: "", email: "", emailLabel: "", value: "", stageId: "", source: "manual", assignedTo: "",
  nextFollowUpAt: "", address: "", city: "", state: "", zip: "", country: "", note: "",
};
type Form = typeof EMPTY;

const field = "w-full h-10 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent";
const lbl = "block text-[13px] font-medium mb-1.5";
const digits = (s: string) => s.replace(/\D/g, "");
const emailOk = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
function words(n: number) {
  if (n >= 1e7) return `${+(n / 1e7).toFixed(2)} crore`;
  if (n >= 1e5) return `${+(n / 1e5).toFixed(2)} lakh`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)} thousand`;
  return "";
}

function Section({ icon: Icon, title, hint, children, id }: { icon: typeof User; title: string; hint?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="rounded-xl border bg-card p-4 md:p-5 scroll-mt-4">
      <header className="flex items-start gap-3 mb-4">
        <span className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 grid place-items-center shrink-0"><Icon className="w-4 h-4" /></span>
        <div className="min-w-0"><h2 className="font-semibold leading-tight">{title}</h2>{hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}</div>
      </header>
      {children}
    </section>
  );
}

function LabelPick({ value, onChange, aria }: { value: string; onChange: (v: string) => void; aria: string }) {
  return (
    <SelectField aria-label={aria} value={value} onChange={(e) => onChange(e.target.value)}
      className="h-10 rounded-lg border border-input bg-background px-2 text-sm text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500 shrink-0">
      <option value="">Label</option>{LABELS.map((l) => <option key={l}>{l}</option>)}
    </SelectField>
  );
}

export function NewLeadPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useCurrentUser();
  const team = useTeam();
  const customFields = useCustomFields(true);
  const [stages, setStages] = useState<Stage[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [phones, setPhones] = useState<Entry[]>([]);
  const [emails, setEmails] = useState<Entry[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const [showTracking, setShowTracking] = useState(false);
  const [dupes, setDupes] = useState<Dupe[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<"" | "open" | "another">("");
  const [serverError, setServerError] = useState("");
  const [dirty, setDirty] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const dupesRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  const salesOnly = !!user && user.role !== "admin" && user.appRoles?.crm !== "manager";
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setForm((f) => ({ ...f, [k]: v })); setDirty(true); if (errors[k]) setErrors((e) => { const n = { ...e }; delete n[k]; return n; }); };

  // Stages, then defaults from the link (?stage= &source=)
  useEffect(() => {
    fetch("/api/stages", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then((s: Stage[]) => {
      setStages(s);
      const want = params.get("stage");
      setForm((f) => ({ ...f, stageId: f.stageId || (s.find((x) => x.id === want) ?? s.find((x) => x.type !== "won" && x.type !== "lost") ?? s[0])?.id || "" }));
    }).catch(() => {});
    const src = params.get("source");
    if (src && SOURCE_OPTIONS.some((o) => o.value === src)) setForm((f) => ({ ...f, source: src }));
    // Details handed over by another screen (e.g. an email conversation): ?name= &email= &phone=
    const pre = { name: params.get("name"), email: params.get("email"), phone: params.get("phone") };
    if (pre.name || pre.email || pre.phone) setForm((f) => ({ ...f, name: f.name || pre.name || "", email: f.email || pre.email || "", phone: f.phone || pre.phone || "" }));
  }, [params]);
  // A sales member's own leads are the only ones they see, so the lead is theirs by default
  useEffect(() => { if (salesOnly && user) setForm((f) => (f.assignedTo ? f : { ...f, assignedTo: user.id })); }, [salesOnly, user]);
  useEffect(() => { nameRef.current?.focus(); }, []);

  // Warn before leaving with unsaved details
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // Live duplicate check on the main phone and email
  useEffect(() => {
    const phone = form.phone, email = form.email;
    if (digits(phone).length < 7 && !emailOk(email)) { setDupes([]); return; }
    const t = setTimeout(() => {
      fetch("/api/leads/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: digits(phone).length >= 7 ? phone : "", email: emailOk(email) ? email : "" }) }).then((r) => (r.ok ? r.json() : { duplicates: [] })).then((d) => setDupes(d.duplicates ?? [])).catch(() => {});
    }, 450);
    return () => clearTimeout(t);
  }, [form.phone, form.email]);

  const addTag = (raw: string) => {
    const parts = raw.split(",").map((t) => t.trim().replace(/\s+/g, " ").slice(0, 30)).filter(Boolean);
    if (!parts.length) return;
    setTags((cur) => { const out = [...cur]; for (const p of parts) if (!out.some((x) => x.toLowerCase() === p.toLowerCase()) && out.length < 12) out.push(p); return out; });
    setTagDraft(""); setDirty(true);
  };

  useEffect(() => { dupesRef.current = dupes.length > 0; }, [dupes]);
  const value = Number(form.value) || 0;
  const stage = stages.find((s) => s.id === form.stageId);
  const owner = team.find((t) => t.id === form.assignedTo);
  const filled = useMemo(() => {
    const checks = [form.name, form.phone || form.email, form.company, value > 0, form.nextFollowUpAt, form.city || form.address];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [form, value]);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = w("Enter the lead's name");
    if (form.phone && digits(form.phone).length < 7) e.phone = "That number looks too short";
    if (form.email && !emailOk(form.email)) e.email = "That email doesn't look right";
    if (form.value && (isNaN(Number(form.value)) || Number(form.value) < 0)) e.value = "Enter an amount in rupees";
    if (phones.some((p) => p.v && digits(p.v).length < 7)) e.phones = "One of the other numbers looks too short";
    if (emails.some((p) => p.v && !emailOk(p.v))) e.emails = "One of the other emails doesn't look right";
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) document.getElementById(`f-${first}`)?.focus();
    return !first;
  }

  const submit = useCallback(async (mode: "open" | "another", force = false) => {
    if (saving || !validate()) return;
    setSaving(mode); setServerError("");
    try {
      const r = await fetch("/api/leads", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form, value, assignedTo: form.assignedTo || null, force,
          extraPhones: phones.filter((p) => p.v.trim()).map((p) => ({ v: p.v.trim(), ...(p.label && { label: p.label }) })),
          extraEmails: emails.filter((p) => p.v.trim()).map((p) => ({ v: p.v.trim(), ...(p.label && { label: p.label }) })),
          tags: tagDraft.trim() ? [...tags, tagDraft.trim()] : tags, custom, ...tracking,
        }),
      });
      if (r.status === 409) {
        const d = await r.json().catch(() => ({}));
        setDupes((d.duplicates ?? []).map((x: Dupe) => ({ ...x, stage: x.stage ?? "", createdAt: x.createdAt ?? "" })));
        setServerError(d.blocked ? d.error : w("This person may already be in your CRM. Open the existing lead, or add a new one anyway."));
        return;
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setServerError(d.error ?? w("Couldn't add the lead. Try again.")); return; }
      setDirty(false);
      if (mode === "open") { router.push(`/crm/leads/${d.id}`); return; }
      toast(`Added ${d.name}`, { label: "Open", run: () => router.push(`/crm/leads/${d.id}`) });
      // Keep where it goes (stage, source, owner); clear the person
      setForm((f) => ({ ...EMPTY, stageId: f.stageId, source: f.source, assignedTo: f.assignedTo }));
      setPhones([]); setEmails([]); setTags([]); setTagDraft(""); setCustom({}); setTracking({}); setDupes([]); setErrors({});
      document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
      setTimeout(() => nameRef.current?.focus(), 50);
    } catch {
      setServerError("Couldn't reach the server. Check your connection and try again.");
    } finally { setSaving(""); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, phones, emails, tags, tagDraft, custom, tracking, value, saving]);

  // Ctrl/⌘ + Enter saves from anywhere on the page
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); submit("open", dupesRef.current); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [submit]);

  const [askLeave, setAskLeave] = useState(false);
  const cancel = () => { if (dirty) setAskLeave(true); else router.push("/crm/pipeline"); };

  const err = (k: string) => errors[k] && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors[k]}</p>;
  const ring = (k: string) => (errors[k] ? " !border-red-400 focus:!ring-red-400" : "");

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <form ref={formRef} noValidate onSubmit={(e) => { e.preventDefault(); submit("open", dupes.length > 0); }} className="max-w-6xl mx-auto px-4 pt-4 md:px-6 md:pt-6 lg:pb-6">
          <button type="button" onClick={cancel} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-3">
            <ArrowLeft className="w-4 h-4" /> Pipeline
          </button>
          <div className="flex flex-wrap items-end gap-3 mb-5">
            <div className="mr-auto min-w-0">
              <h1 className="text-2xl font-bold">{w("Add a lead")}</h1>
              <p className="text-sm text-muted-foreground">Only the name is required. Everything else can be filled in later.</p>
            </div>
            <kbd className="hidden md:inline-flex text-[11px] text-muted-foreground border rounded px-1.5 py-0.5">Ctrl + Enter to save</kbd>
            <EnquiryAi onRead={(e) => {
              setForm((f) => ({ ...f, name: e.name || f.name, company: e.company || f.company, phone: e.phone || f.phone, email: e.email || f.email, city: e.city || f.city, state: e.state || f.state, zip: e.zip || f.zip,
                value: e.value ? String(e.value) : f.value, note: e.note ? [f.note, e.note].filter(Boolean).join("\n") : f.note }));
              setDirty(true);
            }} />
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
            <div className="space-y-5 min-w-0">
              {/* Contact */}
              <Section icon={UserRound} title="Contact" hint={w("Who is this lead, and how do you reach them?")}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="f-name" className={lbl}>Full name <span className="text-red-500">*</span></label>
                    <div className="relative">
                      <User className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
                      <input id="f-name" ref={nameRef} autoComplete="off" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Ravi Sharma" maxLength={120} aria-invalid={!!errors.name} className={`${field} pl-9 h-11 text-base${ring("name")}`} />
                    </div>
                    {err("name")}
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="f-company" className={lbl}>Company</label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
                      <input id="f-company" value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="Sharma Traders" maxLength={120} className={`${field} pl-9`} />
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="f-phone" className={lbl}>Phone</label>
                    <div className="flex gap-2">
                      <div className="relative flex-1 min-w-0">
                        <Phone className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
                        <input id="f-phone" type="tel" inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98765 43210" aria-invalid={!!errors.phone} className={`${field} pl-9${ring("phone")}`} />
                      </div>
                      <LabelPick aria="Phone label" value={form.phoneLabel} onChange={(v) => set("phoneLabel", v)} />
                    </div>
                    {err("phone")}
                    {phones.map((p, i) => (
                      <div key={i} className="flex gap-2 mt-2">
                        <input aria-label={`Other phone ${i + 1}`} type="tel" inputMode="tel" value={p.v} onChange={(e) => { setPhones((l) => l.map((x, j) => (j === i ? { ...x, v: e.target.value } : x))); setDirty(true); }} placeholder="Another number" className={`${field} flex-1 min-w-0`} />
                        <LabelPick aria={`Other phone ${i + 1} label`} value={p.label} onChange={(v) => setPhones((l) => l.map((x, j) => (j === i ? { ...x, label: v } : x)))} />
                        <button type="button" onClick={() => setPhones((l) => l.filter((_, j) => j !== i))} aria-label={`Remove phone ${i + 1}`} className="w-10 shrink-0 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted grid place-items-center"><X className="w-4 h-4" /></button>
                      </div>
                    ))}
                    {errors.phones && <p className="mt-1 text-xs text-red-600">{errors.phones}</p>}
                    {phones.length < 10 && <button type="button" onClick={() => setPhones((l) => [...l, { v: "", label: "" }])} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"><Plus className="w-3.5 h-3.5" /> Add another number</button>}
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="f-email" className={lbl}>Email</label>
                    <div className="flex gap-2">
                      <div className="relative flex-1 min-w-0">
                        <Mail className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
                        <input id="f-email" type="email" inputMode="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="ravi@example.com" aria-invalid={!!errors.email} className={`${field} pl-9${ring("email")}`} />
                      </div>
                      <LabelPick aria="Email label" value={form.emailLabel} onChange={(v) => set("emailLabel", v)} />
                    </div>
                    {err("email")}
                    {emails.map((p, i) => (
                      <div key={i} className="flex gap-2 mt-2">
                        <input aria-label={`Other email ${i + 1}`} type="email" value={p.v} onChange={(e) => { setEmails((l) => l.map((x, j) => (j === i ? { ...x, v: e.target.value } : x))); setDirty(true); }} placeholder="Another email" className={`${field} flex-1 min-w-0`} />
                        <LabelPick aria={`Other email ${i + 1} label`} value={p.label} onChange={(v) => setEmails((l) => l.map((x, j) => (j === i ? { ...x, label: v } : x)))} />
                        <button type="button" onClick={() => setEmails((l) => l.filter((_, j) => j !== i))} aria-label={`Remove email ${i + 1}`} className="w-10 shrink-0 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted grid place-items-center"><X className="w-4 h-4" /></button>
                      </div>
                    ))}
                    {errors.emails && <p className="mt-1 text-xs text-red-600">{errors.emails}</p>}
                    {emails.length < 10 && <button type="button" onClick={() => setEmails((l) => [...l, { v: "", label: "" }])} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"><Plus className="w-3.5 h-3.5" /> Add another email</button>}
                  </div>
                </div>
              </Section>

              {/* Deal */}
              <Section icon={Briefcase} title="Deal" hint="Where it sits in your pipeline and who follows it up.">
                <div className="space-y-4">
                  <div>
                    <span className={lbl}>Stage</span>
                    <div role="radiogroup" aria-label="Stage" className="flex flex-wrap gap-2">
                      {stages.map((s) => {
                        const on = s.id === form.stageId;
                        return (
                          <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => set("stageId", s.id)}
                            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-sm transition-colors ${on ? "border-transparent text-white shadow-sm" : "hover:bg-muted"}`}
                            style={on ? { backgroundColor: s.color } : undefined}>
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: on ? "rgba(255,255,255,.85)" : s.color }} />{s.name}
                          </button>
                        );
                      })}
                      {!stages.length && <span className="skeleton h-9 w-64 rounded-full" />}
                    </div>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="f-value" className={lbl}>Deal value</label>
                      <div className="relative">
                        <IndianRupee className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
                        <input id="f-value" inputMode="decimal" value={form.value} onChange={(e) => set("value", e.target.value.replace(/[^\d.]/g, ""))} placeholder="50000" aria-invalid={!!errors.value} className={`${field} pl-9 tabular-nums${ring("value")}`} />
                      </div>
                      {err("value") || (value > 0 && <p className="mt-1 text-xs text-muted-foreground tabular-nums">{inr(value)}{words(value) && ` · ${words(value)}`}</p>)}
                    </div>
                    <div>
                      <span className={lbl}>Owner</span>
                      <Dropdown aria-label="Owner" value={form.assignedTo} onChange={(v) => set("assignedTo", v)}
                        options={[{ value: "", label: "Unassigned (assignment rules decide)" }, ...team.map((t) => ({ value: t.id, label: t.id === user?.id ? `${t.name} (me)` : t.name }))]} />
                      {salesOnly && form.assignedTo !== user?.id && <p className="mt-1 text-xs text-amber-600">{w("You only see your own leads, so you won't see this one after saving.")}</p>}
                    </div>
                  </div>
                  <div>
                    <span className={lbl}>Source</span>
                    <div role="radiogroup" aria-label="Source" className="flex flex-wrap gap-2">
                      {SOURCE_OPTIONS.map((o) => (
                        <button key={o.value} type="button" role="radio" aria-checked={form.source === o.value} onClick={() => set("source", o.value)}
                          className={`h-9 px-3 rounded-lg border text-sm transition-colors ${form.source === o.value ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-medium" : "hover:bg-muted"}`}>{o.label}</button>
                      ))}
                    </div>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <span className={`${lbl} flex items-center gap-1.5`}><CalendarClock className="w-3.5 h-3.5" /> Next follow-up</span>
                      <DateTimeField label="Next follow-up" value={form.nextFollowUpAt} onChange={(v) => set("nextFollowUpAt", v)} />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor="f-tags" className={`${lbl} flex items-center gap-1.5`}><Tag className="w-3.5 h-3.5" /> Tags</label>
                      <div className="min-h-10 rounded-lg border border-input bg-background px-2 py-1.5 flex flex-wrap items-center gap-1.5 focus-within:ring-2 focus-within:ring-indigo-500">
                        {tags.map((t) => (
                          <span key={t} className="inline-flex items-center gap-1 rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-medium pl-2 pr-1 py-0.5">
                            {t}<button type="button" onClick={() => setTags((l) => l.filter((x) => x !== t))} aria-label={`Remove tag ${t}`} className="rounded hover:bg-indigo-100 dark:hover:bg-indigo-900 p-0.5"><X className="w-3 h-3" /></button>
                          </span>
                        ))}
                        <input id="f-tags" value={tagDraft} onChange={(e) => { if (e.target.value.endsWith(",")) addTag(e.target.value); else setTagDraft(e.target.value); }}
                          onKeyDown={(e) => { if (e.key === "Enter" && tagDraft.trim()) { e.preventDefault(); addTag(tagDraft); } else if (e.key === "Backspace" && !tagDraft && tags.length) setTags((l) => l.slice(0, -1)); }}
                          onBlur={() => tagDraft.trim() && addTag(tagDraft)} placeholder={tags.length ? "" : "Hot, Repeat buyer… (Enter to add)"} className="flex-1 min-w-24 bg-transparent text-sm outline-none h-7 px-1" />
                      </div>
                    </div>
                  </div>
                </div>
              </Section>

              {/* Address */}
              <Section icon={MapPin} title="Address" hint="Used on quotes and invoices, and for location-based rules.">
                <div className="grid gap-4 sm:grid-cols-6">
                  <div className="sm:col-span-6"><label htmlFor="f-address" className={lbl}>Street address</label><input id="f-address" value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="Shop 12, MG Road" maxLength={300} className={field} /></div>
                  <div className="sm:col-span-2"><label htmlFor="f-city" className={lbl}>City</label><input id="f-city" value={form.city} onChange={(e) => set("city", e.target.value)} placeholder="Pune" maxLength={80} className={field} /></div>
                  <div className="sm:col-span-2"><label htmlFor="f-state" className={lbl}>State</label><input id="f-state" list="in-states" value={form.state} onChange={(e) => set("state", e.target.value)} placeholder="Maharashtra" maxLength={80} className={field} />
                    <datalist id="in-states">{STATES.map((s) => <option key={s} value={s} />)}</datalist></div>
                  <div className="sm:col-span-1"><label htmlFor="f-zip" className={lbl}>PIN code</label><input id="f-zip" inputMode="numeric" value={form.zip} onChange={(e) => set("zip", e.target.value)} placeholder="411001" maxLength={12} className={`${field} tabular-nums`} /></div>
                  <div className="sm:col-span-1"><label htmlFor="f-country" className={lbl}>Country</label><input id="f-country" value={form.country} onChange={(e) => set("country", e.target.value)} placeholder="India" maxLength={80} className={field} /></div>
                </div>
              </Section>

              {customFields.length > 0 && (
                <Section icon={SlidersHorizontal} title="More details" hint="Your business's own fields, from CRM settings.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {customFields.map((f) => (
                      <div key={f.key} className={f.type === "long_text" ? "sm:col-span-2" : ""}>
                        <span className={lbl}>{f.label}</span>
                        <CustomFieldInput field={f} value={custom[f.key] ?? ""} onChange={(v) => { setCustom((c) => ({ ...c, [f.key]: v })); setDirty(true); }}
                          className={f.type === "long_text" ? "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" : field} />
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              <Section icon={MessageSquareText} title="First note" hint="What they asked for, how you met them, anything worth remembering.">
                <textarea id="f-note" aria-label="First note" value={form.note} onChange={(e) => set("note", e.target.value)} rows={4} maxLength={5000}
                  placeholder="Called from the Diwali ad. Wants a quote for 3 branches by Friday."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y" />
              </Section>

              <section className="rounded-xl border bg-card">
                <button type="button" onClick={() => setShowTracking((s) => !s)} aria-expanded={showTracking} className="w-full flex items-center gap-3 p-4 md:px-5 text-left">
                  <span className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 grid place-items-center shrink-0"><Megaphone className="w-4 h-4" /></span>
                  <span className="min-w-0 mr-auto"><span className="block font-semibold leading-tight">Campaign tracking</span><span className="block text-xs text-muted-foreground mt-0.5">Optional. UTM tags, form and landing page, for reports by campaign.</span></span>
                  <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${showTracking ? "rotate-180" : ""}`} />
                </button>
                {showTracking && (
                  <div className="grid gap-4 sm:grid-cols-2 px-4 md:px-5 pb-5">
                    {TRACKING.map(([k, l, ph]) => (
                      <div key={k}><label htmlFor={`f-${k}`} className={lbl}>{l}</label>
                        <input id={`f-${k}`} value={tracking[k] ?? ""} onChange={(e) => { setTracking((t) => ({ ...t, [k]: e.target.value })); setDirty(true); }} placeholder={ph} maxLength={300} className={field} /></div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Summary and actions */}
            <aside className="space-y-4 lg:sticky lg:top-4">
              <div className="rounded-xl border bg-card p-4">
                <div className="flex items-center gap-3">
                  <span className="w-11 h-11 rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 grid place-items-center text-lg font-bold shrink-0">{form.name.trim().charAt(0).toUpperCase() || <User className="w-5 h-5" />}</span>
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{form.name.trim() || w("New lead")}</p>
                    <p className="text-xs text-muted-foreground truncate">{form.company.trim() || "No company"}</p>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg bg-muted/50 px-3 py-2 min-w-0"><dt className="text-[11px] text-muted-foreground">Value</dt><dd className="font-semibold tabular-nums truncate">{value ? inr(value) : "–"}</dd></div>
                  <div className="rounded-lg bg-muted/50 px-3 py-2 min-w-0"><dt className="text-[11px] text-muted-foreground">Stage</dt><dd className="font-medium truncate flex items-center gap-1.5">{stage && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: stage.color }} />}{stage?.name ?? "–"}</dd></div>
                  <div className="rounded-lg bg-muted/50 px-3 py-2 min-w-0 col-span-2"><dt className="text-[11px] text-muted-foreground">Owner</dt><dd className="font-medium truncate">{owner ? owner.name : "Unassigned"}</dd></div>
                </dl>
                <div className="mt-4">
                  <div className="flex justify-between text-[11px] text-muted-foreground mb-1"><span>Profile filled in</span><span className="tabular-nums">{filled}%</span></div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full bg-indigo-500 transition-all" style={{ width: `${filled}%` }} /></div>
                </div>
              </div>

              {dupes.length > 0 && (
                <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-4 text-sm">
                  <p className="font-medium flex items-center gap-1.5 text-amber-800 dark:text-amber-200"><AlertTriangle className="w-4 h-4" /> Already in your CRM?</p>
                  <ul className="mt-2 space-y-2">
                    {dupes.map((d) => (
                      <li key={d.id}>
                        <Link href={`/crm/leads/${d.id}`} className="block rounded-lg bg-card border px-3 py-2 hover:border-amber-400">
                          <span className="block font-medium truncate">{d.name}{d.company ? ` · ${d.company}` : ""}</span>
                          <span className="block text-xs text-muted-foreground truncate">{[d.phone, d.email, d.stage].filter(Boolean).join(" · ")}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {serverError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-3 py-2 text-sm text-red-700 dark:text-red-300">{serverError}</p>}

              <div className="hidden lg:flex flex-col gap-2">
                <button type="submit" disabled={!!saving} className="h-10 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60">
                  {saving === "open" && <Loader2 className="w-4 h-4 animate-spin" />}{dupes.length ? w("Add as a new lead anyway") : w("Add lead")}
                </button>
                <button type="button" onClick={() => submit("another", dupes.length > 0)} disabled={!!saving} className="h-10 rounded-lg border font-medium hover:bg-muted inline-flex items-center justify-center gap-2 disabled:opacity-60">
                  {saving === "another" && <Loader2 className="w-4 h-4 animate-spin" />} Add and start another
                </button>
                <button type="button" onClick={cancel} className="h-9 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
              </div>
            </aside>
          </div>

          {/* Phone / tablet action bar */}
          <div className="lg:hidden sticky bottom-0 z-20 -mx-4 md:-mx-6 mt-5 border-t bg-card/95 backdrop-blur px-4 py-3 flex gap-2">
            <button type="button" onClick={() => submit("another", dupes.length > 0)} disabled={!!saving} className="h-11 px-4 rounded-lg border text-sm font-medium hover:bg-muted disabled:opacity-60">Add + another</button>
            <button type="submit" disabled={!!saving} className="flex-1 h-11 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60">
              {saving === "open" && <Loader2 className="w-4 h-4 animate-spin" />}{dupes.length ? "Add anyway" : w("Add lead")}
            </button>
          </div>
        </form>

        {askLeave && (
          <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-4" onClick={() => setAskLeave(false)}>
            <div role="dialog" aria-modal="true" aria-labelledby="leave-title" className="pop-in w-full max-w-sm rounded-xl bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <h2 id="leave-title" className="font-semibold">{w("Discard this lead?")}</h2>
              <p className="text-sm text-muted-foreground mt-1">What you&apos;ve typed will be lost.</p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setAskLeave(false)} className="h-9 px-3 rounded-lg border text-sm font-medium hover:bg-muted">Keep editing</button>
                <button type="button" onClick={() => { setDirty(false); router.push("/crm/pipeline"); }} className="h-9 px-3 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700">Discard</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
