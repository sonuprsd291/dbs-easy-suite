"use client";

import { useCloseGuard } from "@/components/ui/close-guard";

import { useShortcutActions } from "@/components/shortcuts/shortcuts";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, Search, X, MessageSquare, Phone, Mail, Building2, Trash2, Globe } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { useCurrentUser } from "@/components/auth/use-current-user";
import type { Billing } from "@/lib/billing";
import { BillingFields, billingForm, emptyBilling, type BillingForm } from "./billing-fields";

type ContactRow = Billing & {
  id: string; name: string; phone: string | null; email: string | null; company: string | null;
  labels: string | null; notes: string | null; leadCount: number; createdAt: string;
};
interface Detail {
  contact: ContactRow;
  conversationId: string | null;
  leads: { id: string; name: string; value: number; source: string; createdAt: string; stage: string; stageColor: string }[];
}

const parse = (raw: string | null): string[] => { try { return raw ? JSON.parse(raw) : []; } catch { return []; } };
const LABEL_STYLE: Record<string, string> = {
  customer: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  prospect: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  lead: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  vendor: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  supplier: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  partner: "bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300",
};
const chip = (l: string) => LABEL_STYLE[l.toLowerCase()] ?? "bg-muted text-foreground";
const json = { "Content-Type": "application/json" };

/**
 * Company box on a person: suggests matching companies as you type (from Companies). Picking one links
 * the person to it; a new name creates the company when the person is saved.
 */
function CompanyInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [rows, setRows] = useState<{ id: string; name: string; gstin?: string | null; labels: string | null; contactCount: number }[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const q = value.trim();
    if (!open || q.length < 1) { setRows([]); return; }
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
      <label className="block">
        <span className="text-xs text-muted-foreground flex items-center gap-1 mb-1"><Building2 className="w-3 h-3" /> Company</span>
        <input aria-label="Search companies or type a new one" value={value} autoComplete="off" placeholder="Search companies or type a new one"
          role="combobox" aria-expanded={open && rows.length > 0} aria-controls="company-options" aria-autocomplete="list"
          onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!open || !rows.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            if (e.key === "Enter") { e.preventDefault(); pick(rows[active].name); }
            if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); }
          }}
          className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
      </label>
      {open && value.trim() && (rows.length > 0 || value.trim().length >= 2) && (
        <ul id="company-options" role="listbox" className="absolute z-20 mt-1 w-full rounded-xl border bg-popover shadow-lg overflow-hidden max-h-64 overflow-y-auto">
          {rows.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(c.name)}
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2.5 hover:bg-muted ${i === active ? "bg-muted" : ""}`}>
                <span className="grid place-items-center w-7 h-7 rounded-lg shrink-0 tone-violet"><Building2 className="w-3.5 h-3.5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium truncate">{c.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{[c.gstin, ...parse(c.labels), `${c.contactCount} ${c.contactCount === 1 ? "contact" : "contacts"}`].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            </li>
          ))}
          {!exact && value.trim().length >= 2 && (
            <li className="px-3 py-2 text-xs text-muted-foreground border-t">Not listed: “{value.trim()}” is added as a new company when you save.</li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Add / remove labels: current chips, quick suggestions, and a box for a new one. */
function LabelEditor({ labels, setLabels, suggestions }: { labels: string[]; setLabels: (l: string[]) => void; suggestions: string[] }) {
  const [newLabel, setNewLabel] = useState("");
  const addLabel = (l: string) => {
    const v = l.trim().slice(0, 30);
    if (v && !labels.some((x) => x.toLowerCase() === v.toLowerCase())) setLabels([...labels, v]);
    setNewLabel("");
  };
  return (
    <div>
      <span className="text-xs text-muted-foreground block mb-1">Labels</span>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {labels.length === 0 && <span className="text-xs text-muted-foreground">None yet</span>}
        {labels.map((l) => <LabelChip key={l} l={l} onRemove={() => setLabels(labels.filter((x) => x !== l))} />)}
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {suggestions.filter((s) => !labels.some((x) => x.toLowerCase() === s.toLowerCase())).slice(0, 8).map((s) => (
          <button key={s} type="button" onClick={() => addLabel(s)} className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground">+ {s}</button>
        ))}
      </div>
      <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLabel(newLabel); } }}
        placeholder="New label, press Enter" className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
    </div>
  );
}

function LabelChip({ l, onRemove }: { l: string; onRemove?: () => void }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${chip(l)}`}>
      {l}
      {onRemove && <button onClick={onRemove} aria-label={`Remove ${l}`} className="opacity-60 hover:opacity-100"><X className="w-3 h-3" /></button>}
    </span>
  );
}

export function ContactsView() {
  const { user } = useCurrentUser();
  const [rows, setRows] = useState<ContactRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [all, setAll] = useState(0);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [label, setLabel] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("new") === "1") setAdding(true); }, []);
  useShortcutActions({ new: () => setAdding(true) });
  const seq = useRef(0);
  const [tab, setTab] = useState<"people" | "companies">("people");

  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const r = await fetch(`/api/contacts?limit=500${label ? `&label=${encodeURIComponent(label)}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`, { cache: "no-store" });
      if (r.ok && n === seq.current) {
        const d = await r.json();
        setRows(d.contacts); setCounts(d.counts); setAll(d.all); setDefaults(d.defaultLabels ?? []);
      }
    } finally { if (n === seq.current) setLoading(false); }
  }, [label, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  if (tab === "companies") {
    return (
      <div className="app-shell bg-background">
        <Sidebar />
        <main className="flex-1 min-w-0 overflow-y-auto">
          <div className="max-w-5xl mx-auto p-4 md:p-8">
            <Header tab={tab} setTab={setTab} onAdd={() => {}} />
            <CompaniesPane isAdmin={user?.role === "admin"} />
          </div>
        </main>
      </div>
    );
  }

  const chips = [...new Set([...defaults, ...Object.keys(counts)])];

  return (
    <div className="app-shell bg-background">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-4 md:p-8">
          <Header tab={tab} setTab={setTab} onAdd={() => setAdding(true)} />

          <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
            {[{ key: "", name: "Everyone", n: all }, ...chips.map((c) => ({ key: c, name: c, n: counts[c] ?? 0 }))].map((c) => (
              <button key={c.key} onClick={() => setLabel(c.key)}
                className={`shrink-0 rounded-full border px-3 py-1 text-sm ${label === c.key ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                {c.name} <span className="opacity-60 tabular-nums">{c.n}</span>
              </button>
            ))}
          </div>

          <div className="relative my-3">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input aria-label="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email or company"
              className="w-full rounded-lg border bg-card pl-9 pr-3 py-2 text-sm" />
          </div>

          {loading ? <RowsSkeleton rows={5} /> : rows.length === 0 ? (
            <p className="text-center text-muted-foreground py-16">{q || label ? "No contacts match." : "No contacts yet. New leads show up here automatically."}</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {rows.map((c) => (
                <li key={c.id}>
                  <button onClick={() => setOpenId(c.id)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-muted/50">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{c.name}</div>
                      <div className="text-xs text-muted-foreground truncate">{[c.phone, c.email, c.company].filter(Boolean).join(" · ") || "No details"}</div>
                    </div>
                    <div className="hidden sm:flex flex-wrap gap-1 justify-end max-w-[40%]">{parse(c.labels).map((l) => <LabelChip key={l} l={l} />)}</div>
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">{c.leadCount} {c.leadCount === 1 ? "lead" : "leads"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      {(openId || adding) && (
        <ContactPanel id={openId} isAdmin={user?.role === "admin"} suggestions={chips}
          onClose={() => { setOpenId(null); setAdding(false); }} onChanged={load} onCreated={(id) => { setAdding(false); setOpenId(id); load(); }} />
      )}
    </div>
  );
}

function Header({ tab, setTab, onAdd }: { tab: "people" | "companies"; setTab: (t: "people" | "companies") => void; onAdd: () => void }) {
  return (
    <div className="mb-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Contacts</h1>
          <p className="text-sm text-muted-foreground">Everyone and every company you deal with. New leads are added automatically.</p>
        </div>
        {tab === "people" && (
          <button onClick={onAdd} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground text-background px-3 py-2 text-sm font-medium shrink-0">
            <Plus className="w-4 h-4" /> Add contact
          </button>
        )}
      </div>
      <div className="inline-flex rounded-lg border p-0.5 text-sm">
        {([["people", "People"], ["companies", "Companies"]] as const).map(([k, n]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1 rounded-md ${tab === k ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}>{n}</button>
        ))}
      </div>
    </div>
  );
}

interface CompanyRow { id: string; name: string; website: string | null; phone: string | null; email: string | null; notes: string | null; labels: string | null; gstin?: string | null; billingName?: string | null; contactCount: number }
const COMPANY_LABELS = ["Customer", "Prospect", "Vendor", "Partner"];

function CompaniesPane({ isAdmin }: { isAdmin: boolean }) {
  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [q, setQ] = useState("");
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | "new" | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/companies", { cache: "no-store" });
      if (r.ok) setRows(await r.json());
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  // Label counts and filtering happen here: the list is all companies you can see
  const counts: Record<string, number> = {};
  for (const r of rows) for (const l of parse(r.labels)) counts[l] = (counts[l] ?? 0) + 1;
  const chips = [...new Set([...COMPANY_LABELS, ...Object.keys(counts)])];
  const t = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!label || parse(r.labels).some((l) => l.toLowerCase() === label.toLowerCase()))
    && (!t || [r.name, r.website, r.email, r.phone, r.billingName, r.gstin, ...parse(r.labels)].some((v) => (v ?? "").toLowerCase().includes(t))));
  return (
    <>
      <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
        {[{ key: "", name: "All companies", n: rows.length }, ...chips.map((c) => ({ key: c, name: c, n: counts[c] ?? 0 }))].map((c) => (
          <button key={c.key} onClick={() => setLabel(c.key)}
            className={`shrink-0 rounded-full border px-3 py-1 text-sm ${label === c.key ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {c.name} <span className="opacity-60 tabular-nums">{c.n}</span>
          </button>
        ))}
      </div>
      <div className="flex gap-2 my-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, GSTIN, phone, email or label" className="w-full rounded-lg border bg-card pl-9 pr-3 py-2 text-sm" />
        </div>
        <button onClick={() => setOpen("new")} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground text-background px-3 py-2 text-sm font-medium shrink-0"><Plus className="w-4 h-4" /> Add company</button>
      </div>
      {loading ? <RowsSkeleton rows={4} /> : shown.length === 0 ? (
        <p className="text-center text-muted-foreground py-16">{q || label ? "No companies match." : "No companies yet. They appear when a lead or contact has a company name."}</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {shown.map((c) => (
            <li key={c.id}>
              <button onClick={() => setOpen(c.id)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-muted/50">
                <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">{c.name}</div>
                  <div className="text-xs text-muted-foreground truncate">{[c.gstin, c.website, c.phone, c.email].filter(Boolean).join(" · ") || "No details"}</div>
                  {parse(c.labels).length > 0 && <div className="flex sm:hidden flex-wrap gap-1 mt-1">{parse(c.labels).map((l) => <LabelChip key={l} l={l} />)}</div>}
                </div>
                <div className="hidden sm:flex flex-wrap gap-1 justify-end max-w-[40%]">{parse(c.labels).map((l) => <LabelChip key={l} l={l} />)}</div>
                <span className="text-xs text-muted-foreground tabular-nums shrink-0">{c.contactCount} {c.contactCount === 1 ? "contact" : "contacts"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <CompanyPanel id={open === "new" ? null : open} isAdmin={isAdmin} suggestions={chips} onClose={() => setOpen(null)} onChanged={load} onCreated={(id) => { setOpen(id); load(); }} />}
    </>
  );
}

function CompanyPanel({ id, isAdmin, suggestions, onClose, onChanged, onCreated }: { id: string | null; isAdmin: boolean; suggestions: string[]; onClose: () => void; onChanged: () => void; onCreated: (id: string) => void }) {
  const g = useCloseGuard(onClose);
  const [f, setF] = useState({ name: "", website: "", phone: "", email: "", notes: "" });
  const [bill, setBill] = useState<BillingForm>(emptyBilling());
  const [labels, setLabels] = useState<string[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string; phone: string | null; email: string | null; labels: string | null }[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    setMsg(""); g.setDirty(false);
    if (!id) { setF({ name: "", website: "", phone: "", email: "", notes: "" }); setBill(emptyBilling()); setLabels([]); return; }
    fetch(`/api/companies/${id}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((x) => {
      if (!x) return;
      const c = x.company;
      setF({ name: c.name, website: c.website ?? "", phone: c.phone ?? "", email: c.email ?? "", notes: c.notes ?? "" });
      setBill(billingForm(c));
      setLabels(parse(c.labels));
      setPeople(x.contacts);
    });
  }, [id]);
  async function save() {
    if (!f.name.trim()) { setMsg("Name is required"); return; }
    const r = await fetch(id ? `/api/companies/${id}` : "/api/companies", { method: id ? "PATCH" : "POST", headers: json, body: JSON.stringify({ ...f, ...bill, labels }) });
    const x = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(x.error ?? "Couldn't save"); return; } g.setDirty(false);
    if (!id) onCreated(x.company.id); else { setMsg("Saved"); onChanged(); }
  }
  async function remove() {
    if (!id || !confirm("Delete this company? Its contacts stay, they just lose the link.")) return;
    await fetch(`/api/companies/${id}`, { method: "DELETE" });
    onChanged(); onClose();
  }
  const inp = (k: keyof typeof f, label: string, Icon: typeof Phone) => (
    <label className="block">
      <span className="text-xs text-muted-foreground flex items-center gap-1 mb-1"><Icon className="w-3 h-3" /> {label}</span>
      <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
    </label>
  );
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={g.request}>
      <aside {...g.track} onClick={(e) => e.stopPropagation()} className="w-full max-w-md h-full bg-card border-l overflow-y-auto p-4 md:p-6 space-y-4">
        {g.bar}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{id ? "Company" : "New company"}</h2>
          <button data-no-dirty onClick={g.request} className="p-2 rounded-full hover:bg-muted" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        {inp("name", "Name", Building2)}
        {inp("website", "Website", Globe)}
        {inp("phone", "Phone", Phone)}
        {inp("email", "Email", Mail)}
        <BillingFields kind="business" value={bill} onChange={setBill} />
        <LabelEditor labels={labels} setLabels={setLabels} suggestions={suggestions} />
        <label className="block">
          <span className="text-xs text-muted-foreground mb-1 block">Notes</span>
          <textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </label>
        <div className="flex items-center gap-2">
          <button onClick={save} className="rounded-lg bg-foreground text-background px-4 py-2 text-sm font-medium">{id ? "Save" : "Add company"}</button>
          {id && isAdmin && <button onClick={remove} className="rounded-lg border px-3 py-2 text-sm text-red-600 inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Delete</button>}
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>
        {id && (
          <div className="space-y-2 pt-2 border-t">
            <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">People · {people.length}</h3>
            {people.length === 0 ? <p className="text-sm text-muted-foreground">No contacts linked.</p> : (
              <ul className="space-y-1.5">
                {people.map((p) => (
                  <li key={p.id} className="rounded-lg border px-3 py-2 text-sm">
                    <div className="font-medium truncate">{p.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{[p.phone, p.email].filter(Boolean).join(" · ")}</div>
                    <div className="flex flex-wrap gap-1 mt-1">{parse(p.labels).map((l) => <LabelChip key={l} l={l} />)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function ContactPanel({ id, isAdmin, suggestions, onClose, onChanged, onCreated }: {
  id: string | null; isAdmin: boolean; suggestions: string[]; onClose: () => void; onChanged: () => void; onCreated: (id: string) => void;
}) {
  const g = useCloseGuard(onClose);
  const [d, setD] = useState<Detail | null>(null);
  const [f, setF] = useState({ name: "", phone: "", email: "", company: "", notes: "" });
  const [bill, setBill] = useState<BillingForm>(emptyBilling());
  const [labels, setLabels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    setD(null); setMsg(""); g.setDirty(false);
    if (!id) { setF({ name: "", phone: "", email: "", company: "", notes: "" }); setBill(emptyBilling()); setLabels([]); return; }
    fetch(`/api/contacts/${id}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((x: Detail | null) => {
      if (!x) return;
      setD(x);
      const c = x.contact;
      setF({ name: c.name, phone: c.phone ?? "", email: c.email ?? "", company: c.company ?? "", notes: c.notes ?? "" });
      setBill(billingForm(c));
      setLabels(parse(c.labels));
    });
  }, [id]);

  async function save() {
    if (!f.name.trim()) { setMsg("Name is required"); return; }
    setBusy(true); setMsg("");
    try {
      const body = JSON.stringify({ ...f, ...bill, labels });
      const r = id
        ? await fetch(`/api/contacts/${id}`, { method: "PATCH", headers: json, body })
        : await fetch("/api/contacts", { method: "POST", headers: json, body });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg(x.error ?? "Couldn't save"); return; } g.setDirty(false);
      if (!id) {
        if (x.existing) setMsg("This phone/email already exists, opened that contact.");
        onCreated(x.contact.id);
      } else { setMsg("Saved"); onChanged(); }
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!id || !confirm("Delete this contact? Its leads stay, they just lose the link.")) return;
    await fetch(`/api/contacts/${id}`, { method: "DELETE" });
    onChanged(); onClose();
  }

  const field = (k: keyof typeof f, label: string, Icon: typeof Phone, type = "text") => (
    <label className="block">
      <span className="text-xs text-muted-foreground flex items-center gap-1 mb-1"><Icon className="w-3 h-3" /> {label}</span>
      <input type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={g.request}>
      <aside {...g.track} onClick={(e) => e.stopPropagation()} className="w-full max-w-md h-full bg-card border-l overflow-y-auto p-4 md:p-6 space-y-4">
        {g.bar}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{id ? "Contact" : "New contact"}</h2>
          <button data-no-dirty onClick={g.request} className="p-2 rounded-full hover:bg-muted" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>

        {field("name", "Name", Building2)}
        {field("phone", "Phone", Phone, "tel")}
        {field("email", "Email", Mail, "email")}
        <CompanyInput value={f.company} onChange={(v) => setF({ ...f, company: v })} />
        <BillingFields kind="person" value={bill} onChange={setBill} />

        <LabelEditor labels={labels} setLabels={setLabels} suggestions={suggestions} />

        <label className="block">
          <span className="text-xs text-muted-foreground mb-1 block">Notes</span>
          <textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} className="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </label>

        <div className="flex items-center gap-2">
          <button onClick={save} disabled={busy} className="rounded-lg bg-foreground text-background px-4 py-2 text-sm font-medium disabled:opacity-50">{id ? "Save" : "Add contact"}</button>
          {id && isAdmin && <button onClick={remove} className="rounded-lg border px-3 py-2 text-sm text-red-600 inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Delete</button>}
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>

        {id && d && (
          <div className="space-y-2 pt-2 border-t">
            {d.conversationId && (
              <Link href="/crm/inbox" className="inline-flex items-center gap-1.5 text-sm text-indigo-600 dark:text-indigo-400"><MessageSquare className="w-4 h-4" /> Open WhatsApp chat</Link>
            )}
            <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Leads · {d.leads.length}</h3>
            {d.leads.length === 0 ? <p className="text-sm text-muted-foreground">No leads linked.</p> : (
              <ul className="space-y-1.5">
                {d.leads.map((l) => (
                  <li key={l.id}>
                    <Link href={`/crm/leads/${l.id}`} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted/50">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.stageColor }} />
                      <span className="truncate flex-1">{l.name}</span>
                      <span className="text-xs text-muted-foreground shrink-0">{l.stage} · {l.source}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
