"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Building2, Plus, Users, X } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import type { Billing } from "@/lib/billing";
import type { FieldDef } from "@/lib/contact-fields";
import { SelectField } from "@/components/ui/select-field";

export type Team = { id: string; name: string }[];
export type PersonRow = Billing & {
  id: string; name: string; phone: string | null; email: string | null; company: string | null; companyId: string | null;
  labels: string | null; notes: string | null; leadCount: number; createdAt: string; updatedAt: string; createdBy: string | null;
  jobTitle?: string | null; department?: string | null; altPhone?: string | null; altEmail?: string | null; preferredChannel?: string | null;
  linkedin?: string | null; birthday?: string | null; source?: string | null; ownerId?: string | null;
};
export type CompanyRow = Billing & {
  id: string; name: string; website: string | null; phone: string | null; email: string | null; notes: string | null; labels: string | null;
  createdAt: string; updatedAt: string; contactCount?: number;
  industry?: string | null; size?: string | null; altPhone?: string | null; linkedin?: string | null; source?: string | null; ownerId?: string | null;
};
export type Deal = { id: string; name: string; value: number; source: string; createdAt: string; stage: string; stageColor: string; stageType: string };
export type Doc = { id: string; type: string; number: string; status: string; issueDate: string; dueDate: string | null; total: number; paid: number };
export type Invoices = { list: Doc[]; billed: number; due: number } | null;
export type Proj = { id: string; name: string; status: string; dueDate: string | null; taskCount: number; doneCount: number };

export const parseLabels = (raw: string | null | undefined): string[] => { try { return raw ? JSON.parse(raw) : []; } catch { return []; } };
const LABEL_STYLE: Record<string, string> = {
  customer: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  prospect: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  lead: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  vendor: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  supplier: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  partner: "bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300",
};
export const labelTone = (l: string) => LABEL_STYLE[l.toLowerCase()] ?? "bg-muted text-foreground";
export const JSON_HEADERS = { "Content-Type": "application/json" };
export const inp = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
export const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50 whitespace-nowrap";
export const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`;
export const btnGhost = `${btn} border bg-card hover:bg-muted`;
export const card = "rounded-xl border bg-card";
/** Money arrives in paise */
export const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
export const fmtDate = (s: string | null | undefined) => (s ? new Date(s.length === 10 ? s + "T00:00:00" : s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
export const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

export function Avatar({ name, company = false, size = "md" }: { name: string; company?: boolean; size?: "sm" | "md" | "lg" }) {
  const s = size === "lg" ? "w-14 h-14 text-lg" : size === "sm" ? "w-8 h-8 text-xs" : "w-10 h-10 text-sm";
  return <span aria-hidden className={`${s} ${company ? "rounded-xl tone-violet" : "rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"} grid place-items-center font-semibold shrink-0`}>
    {company ? <Building2 className={size === "lg" ? "w-6 h-6" : "w-4 h-4"} /> : initials(name)}</span>;
}

export function LabelChip({ l, onRemove }: { l: string; onRemove?: () => void }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${labelTone(l)}`}>
      {l}
      {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${l}`} className="opacity-60 hover:opacity-100"><X className="w-3 h-3" /></button>}
    </span>
  );
}

/** Add / remove labels: current chips, quick suggestions, and a box for a new one. */
export function LabelEditor({ labels, setLabels, suggestions }: { labels: string[]; setLabels: (l: string[]) => void; suggestions: string[] }) {
  const [newLabel, setNewLabel] = useState("");
  const add = (l: string) => {
    const v = l.trim().slice(0, 30);
    if (v && !labels.some((x) => x.toLowerCase() === v.toLowerCase())) setLabels([...labels, v]);
    setNewLabel("");
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {labels.length === 0 && <span className="text-xs text-muted-foreground">No labels yet</span>}
        {labels.map((l) => <LabelChip key={l} l={l} onRemove={() => setLabels(labels.filter((x) => x !== l))} />)}
        {suggestions.filter((s) => !labels.some((x) => x.toLowerCase() === s.toLowerCase())).slice(0, 8).map((s) => (
          <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground">+ {s}</button>
        ))}
      </div>
      <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(newLabel); } }}
        aria-label="New label" placeholder="New label, press Enter" className={inp} />
    </div>
  );
}

/** Company box on a person: suggests companies as you type. A new name creates the company when the person is saved. */
export function CompanyInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [rows, setRows] = useState<{ id: string; name: string; gstin?: string | null; industry?: string | null; contactCount: number }[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const q = value.trim();
    if (!open || !q) { setRows([]); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/companies?q=${encodeURIComponent(q)}`, { cache: "no-store" });
      const list = r.ok ? await r.json() : [];
      setRows(Array.isArray(list) ? list.slice(0, 6) : []); setActive(0);
    }, 150);
    return () => clearTimeout(t);
  }, [value, open]);
  const exact = rows.some((r) => r.name.toLowerCase() === value.trim().toLowerCase());
  const pick = (name: string) => { onChange(name); setOpen(false); setRows([]); };
  return (
    <div className="relative">
      <input aria-label="Company" value={value} autoComplete="off" placeholder="Search companies or type a new one"
        role="combobox" aria-expanded={open && rows.length > 0} aria-controls="company-options" aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !rows.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter") { e.preventDefault(); pick(rows[active].name); }
          if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
        }}
        className={inp} />
      {open && value.trim() && (rows.length > 0 || value.trim().length >= 2) && (
        <ul id="company-options" role="listbox" className="absolute z-20 mt-1 w-full rounded-xl border bg-popover shadow-lg overflow-hidden max-h-64 overflow-y-auto">
          {rows.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(c.name)}
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2.5 hover:bg-muted ${i === active ? "bg-muted" : ""}`}>
                <Avatar name={c.name} company size="sm" />
                <span className="min-w-0 flex-1"><span className="block font-medium truncate">{c.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{[c.industry, c.gstin, `${c.contactCount} ${c.contactCount === 1 ? "person" : "people"}`].filter(Boolean).join(" · ")}</span></span>
              </button>
            </li>
          ))}
          {!exact && value.trim().length >= 2 && <li className="px-3 py-2 text-xs text-muted-foreground border-t">Not listed: “{value.trim()}” is added as a new company when you save.</li>}
        </ul>
      )}
    </div>
  );
}

/** One labelled input */
export function Field({ label, children, wide, hint }: { label: string; children: React.ReactNode; wide?: boolean; hint?: string }) {
  return (
    <label className={`block min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="text-xs font-medium text-muted-foreground block mb-1">{label}</span>{children}
      {hint && <span className="text-[11px] text-muted-foreground mt-0.5 block">{hint}</span>}
    </label>
  );
}

/** Inputs for core fields (job title, industry, owner…) from their definitions */
export function CoreInputs({ defs, value, set, team, only }: { defs: FieldDef[]; value: Record<string, string>; set: (k: string, v: string) => void; team: Team; only?: string[] }) {
  return (
    <>
      {defs.filter((f) => !only || only.includes(f.key)).map((f) => (
        <Field key={f.key} label={f.label} hint={f.hint}>
          {f.type === "select" ? (
            <SelectField className={inp} value={value[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)}><option value="">Not set</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</SelectField>
          ) : f.type === "user" ? (
            <SelectField className={inp} value={value[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)}><option value="">No one</option>{team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
          ) : (
            <>
              <input className={inp} type={f.type === "url" ? "text" : f.type} maxLength={f.max} value={value[f.key] ?? ""} list={f.suggest ? `dl-${f.key}` : undefined}
                placeholder={f.type === "url" ? "linkedin.com/in/…" : undefined} onChange={(e) => set(f.key, e.target.value)} />
              {f.suggest && <datalist id={`dl-${f.key}`}>{f.suggest.map((o) => <option key={o} value={o} />)}</datalist>}
            </>
          )}
        </Field>
      ))}
    </>
  );
}

/** Contacts section frame: sidebar, title, People / Companies switch and a New button */
export function ContactsShell({ children, action, wide = true }: { children: React.ReactNode; action?: React.ReactNode; wide?: boolean }) {
  const path = usePathname();
  const onCompanies = path.startsWith("/contacts/companies");
  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className={`${wide ? "max-w-6xl" : "max-w-5xl"} mx-auto p-4 md:p-8 space-y-4`}>
          <div className="flex flex-wrap items-center gap-3">
            <div className="mr-auto">
              <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Contacts</h1>
              <p className="text-sm text-muted-foreground">The people and businesses you work with, shared by every app.</p>
            </div>
            <div className="max-md:hidden">{action}</div>
          </div>
          <nav aria-label="Contacts" className="flex gap-1 border-b">
            {([["/contacts", "People", Users, !onCompanies], ["/contacts/companies", "Companies", Building2, onCompanies]] as const).map(([href, l, Icon, on]) => (
              <Link key={href} href={href} aria-current={on ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm -mb-px border-b-2 ${on ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}><Icon className="w-4 h-4" />{l}</Link>
            ))}
          </nav>
          {children}
        </div>
      </main>
    </div>
  );
}

/** A record page frame (no section tabs): sidebar and content */
export function RecordShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto"><div className="max-w-6xl mx-auto p-4 md:p-8 space-y-4">{children}</div></main>
    </div>
  );
}

export const NewButton = ({ href, label }: { href: string; label: string }) => <Link href={href} className={btnPrimary}><Plus className="w-4 h-4" /> {label}</Link>;

export const FormHead = ({ t }: { t: string }) => <h2 className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">{t}</h2>;
