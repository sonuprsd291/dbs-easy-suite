"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Loader2, RotateCcw, Search, Upload, X } from "lucide-react";
import { FILE_KINDS, SOURCES, TEMPLATES, type FileKind, type SourceId } from "@/lib/migrate/sources";
import type { MData, FileInfo } from "@/lib/migrate/normalize";
import { api, btnGhost, btnPrimary, card, field, fmtDate, inr, useAcMeta, useConfirm, type AccLite, type Msg } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Target = { to: "new"; type: string; sub: string } | { to: "account"; id: string } | { to: "customer" } | { to: "vendor" } | { to: "skip" };
type Row = { key: string; name: string; group: string; opening: number; guessed: boolean; target: Target; sysName?: string };
type Checks = { debit: number; credit: number; difference: number; notes: string[]; customers: number; vendors: number; invoices: number; bills: number; receivable: number; payable: number };
type Found = { files: FileInfo[]; data: MData; warnings: string[]; rows: Row[]; checks: Checks };
type Past = { id: string; label: string; startDate: string; createdAt: string; undoneAt: string | null; summary: Record<string, number> };

const enc = (t: Target) => (t.to === "new" ? `new:${t.type}:${t.sub}` : t.to === "account" ? `acc:${t.id}` : t.to);
const dec = (v: string): Target => {
  if (v.startsWith("new:")) { const [, type, sub] = v.split(":"); return { to: "new", type, sub }; }
  if (v.startsWith("acc:")) return { to: "account", id: v.slice(4) };
  return { to: v as "customer" | "vendor" | "skip" };
};
const drcr = (p: number) => (p ? `${inr(Math.abs(p))} ${p > 0 ? "Dr" : "Cr"}` : "–");
const dayBefore = (d: string) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };

/** Accounts → Settings → Import from other software. */
export function ImportBooks() {
  const { meta, refresh } = useAcMeta();
  const [source, setSource] = useState<SourceId | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [kinds, setKinds] = useState<Record<string, FileKind>>({});
  const [startDate, setStartDate] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [checks, setChecks] = useState<Checks | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState<{ id: string; summary: Record<string, number> } | null>(null);
  const [past, setPast] = useState<Past[]>([]);
  const { confirm, dialog } = useConfirm();
  const drop = useRef<HTMLInputElement>(null);

  const loadPast = useCallback(() => { api<{ imports: Past[] }>("/api/accounts/migrate").then((r) => r.ok && setPast(r.data.imports)); }, []);
  useEffect(loadPast, [loadPast]);
  useEffect(() => { if (meta && !startDate) setStartDate(meta.settings.startDate); }, [meta, startDate]);
  const src = SOURCES.find((s) => s.id === source);

  async function read(useKinds = kinds) {
    if (!files.length) { setMsg({ ok: false, text: "Add the files you exported" }); return; }
    setBusy(true); setMsg(null);
    const fd = new FormData();
    for (const f of files) fd.append("files", f);
    fd.append("kinds", JSON.stringify(useKinds));
    fd.append("source", source ?? "other");
    const r = await fetch("/api/accounts/migrate", { method: "POST", body: fd }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setMsg({ ok: false, text: j.error ?? "Couldn't read the files" }); return; }
    setFound(j as Found); setRows((j as Found).rows); setChecks((j as Found).checks);
  }

  // Totals follow the mapping as it's changed
  const recheck = useRef<ReturnType<typeof setTimeout> | null>(null);
  function setTarget(key: string, t: Target) {
    const next = rows.map((r) => (r.key === key ? { ...r, target: t, guessed: false } : r));
    setRows(next);
    if (recheck.current) clearTimeout(recheck.current);
    recheck.current = setTimeout(async () => {
      const r = await api<{ checks: Checks }>("/api/accounts/migrate", { method: "POST", body: JSON.stringify({ action: "check", data: found!.data, rows: next }) });
      if (r.ok) setChecks(r.data.checks);
    }, 300);
  }

  async function run() {
    if (!found || !checks) return;
    const ok = await confirm({
      title: "Import into the books?",
      body: `Books will start on ${fmtDate(startDate)}, with balances as at the end of ${fmtDate(dayBefore(startDate))}. ${rows.filter((r) => r.target.to === "new").length} new accounts, ${checks.customers} customers, ${checks.vendors} vendors, ${checks.invoices} unpaid invoices and ${checks.bills} unpaid bills. You can undo it afterwards.`,
      action: "Import",
    });
    if (!ok) return;
    setBusy(true); setMsg(null);
    const r = await api<{ id: string; summary: Record<string, number> }>("/api/accounts/migrate", { method: "POST", body: JSON.stringify({ action: "import", data: found.data, rows, startDate, source }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "The import failed. Nothing was changed." }); return; }
    setDone(r.data); refresh(); loadPast();
  }

  async function undo(id: string) {
    const ok = await confirm({ title: "Undo this import?", body: "The accounts, customers, vendors, invoices and bills it added are removed, and opening balances go back to what they were.", action: "Undo import", danger: true });
    if (!ok) return;
    const r = await api(`/api/accounts/migrate/${id}`, { method: "DELETE" });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't undo" }); return; }
    setMsg({ ok: true, text: "Import undone" }); refresh(); loadPast();
    if (done?.id === id) reset();
  }

  function reset() { setSource(null); setFiles([]); setKinds({}); setFound(null); setRows([]); setChecks(null); setDone(null); setMsg(null); }

  function addFiles(list: FileList | null) {
    if (!list) return;
    const add = [...list].filter((f) => !files.some((x) => x.name === f.name && x.size === f.size));
    setFiles([...files, ...add].slice(0, 12)); setFound(null);
  }
  function template(t: (typeof TEMPLATES)[number]) {
    const csv = t.rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = t.file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="space-y-5">
      {dialog}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-xl border px-3 py-2 text-sm ${msg.ok ? "border-green-200 bg-green-50 text-green-800 dark:bg-green-950/40 dark:border-green-900 dark:text-green-300" : "border-red-200 bg-red-50 text-red-700 dark:bg-red-950/40 dark:border-red-900 dark:text-red-300"}`}>{msg.text}</p>}

      {done ? <Done done={done} startDate={startDate} onUndo={() => undo(done.id)} onAgain={reset} />
        : !source ? (
          <section className={`${card} p-4 md:p-6 space-y-4`}>
            <div><h2 className="font-semibold">Move your books here</h2>
              <p className="text-sm text-muted-foreground">Bring over your accounts with their balances, customers and vendors with what they owe, and unpaid invoices and bills, as on the day you switch. Nothing changes until you review and press Import, and every import can be undone.</p></div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {SOURCES.map((s) => (
                <button key={s.id} onClick={() => setSource(s.id)} className="text-left rounded-xl border p-4 hover:border-indigo-400 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 transition-colors">
                  <span className="flex items-center gap-2 font-medium"><FileSpreadsheet className="w-4 h-4 text-indigo-600 shrink-0" />{s.label}</span>
                  <span className="block text-xs text-muted-foreground mt-1">{s.blurb}</span>
                </button>
              ))}
            </div>
          </section>
        ) : (
          <>
            <section className={`${card} p-4 md:p-6 space-y-5`}>
              <div className="flex items-start gap-2">
                <button className="p-1.5 -ml-1.5 rounded-lg hover:bg-muted" aria-label="Choose other software" onClick={reset}><ArrowLeft className="w-4 h-4" /></button>
                <div><h2 className="font-semibold">From {src?.label}</h2><p className="text-sm text-muted-foreground">Export these, then add them below. Any mix of them works; more files means more detail.</p></div>
              </div>
              <ol className="space-y-2 text-sm list-decimal pl-5 marker:text-muted-foreground">{src?.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">Or fill in a template:</span>
                {TEMPLATES.map((t) => <button key={t.file} type="button" onClick={() => template(t)} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 hover:bg-muted"><Download className="w-3 h-3" />{t.label}</button>)}
              </div>
              <label className="block space-y-1 max-w-sm"><span className="text-sm font-medium">First day in DBS (switch-over date)</span>
                <input type="date" className={field} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                <span className="block text-xs text-muted-foreground">Balances are taken as at the end of {startDate ? fmtDate(dayBefore(startDate)) : "the day before"}. Usually 1 April, the start of a financial year.</span></label>
              <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
                className="rounded-xl border-2 border-dashed p-5 text-center space-y-2">
                <Upload className="w-6 h-6 mx-auto text-muted-foreground" />
                <p className="text-sm">Drop the exported files here, or <button type="button" className="text-indigo-600 font-medium hover:underline" onClick={() => drop.current?.click()}>choose files</button></p>
                <p className="text-xs text-muted-foreground">Excel (.xlsx), CSV or Tally XML · up to 12 files</p>
                <input ref={drop} type="file" multiple accept={src?.accept} className="hidden" aria-label="Exported files" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              </div>
              {files.length > 0 && <ul className="divide-y rounded-xl border">{files.map((f) => (
                <li key={f.name + f.size} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <FileSpreadsheet className="w-4 h-4 text-muted-foreground shrink-0" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="text-xs text-muted-foreground">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                  <button className="p-1 rounded hover:bg-muted" aria-label={`Remove ${f.name}`} onClick={() => { setFiles(files.filter((x) => x !== f)); setFound(null); }}><X className="w-3.5 h-3.5" /></button>
                </li>))}</ul>}
              <button className={btnPrimary} disabled={busy || !files.length} onClick={() => read()}>{busy && !found ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}{found ? "Read again" : "Read files"}</button>
            </section>

            {found && checks && <Review found={found} rows={rows} checks={checks} accounts={meta?.accounts ?? []} types={meta?.types ?? []}
              setTarget={setTarget} setKind={(k, v) => { const n = { ...kinds, [k]: v }; setKinds(n); read(n); }} busy={busy} onImport={run} />}
          </>
        )}

      {past.length > 0 && (
        <section className={`${card} p-4 md:p-6 space-y-3`}>
          <h2 className="font-semibold">Past imports</h2>
          <ul className="divide-y">{past.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="font-medium">{p.label}</span>
              <span className="text-muted-foreground">{fmtDate(p.createdAt.slice(0, 10))} · books from {fmtDate(p.startDate)} · {p.summary.accounts ?? 0} accounts, {p.summary.customers ?? 0} customers, {p.summary.vendors ?? 0} vendors</span>
              {p.undoneAt ? <span className="ml-auto text-xs text-muted-foreground">Undone</span>
                : <button className={`${btnGhost} ml-auto`} onClick={() => undo(p.id)}><RotateCcw className="w-4 h-4" />Undo</button>}
            </li>))}</ul>
        </section>
      )}
    </div>
  );
}

function Review({ found, rows, checks, accounts, types, setTarget, setKind, busy, onImport }: {
  found: Found; rows: Row[]; checks: Checks; accounts: AccLite[]; types: { id: string; label: string; subs: { id: string; label: string }[] }[];
  setTarget: (k: string, t: Target) => void; setKind: (k: string, v: FileKind) => void; busy: boolean; onImport: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "check" | "new" | "matched">("all");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"accounts" | "customers" | "vendors">("accounts");
  const shown = useMemo(() => rows.filter((r) => (filter === "all" || (filter === "check" && r.guessed) || (filter === "new" && r.target.to === "new") || (filter === "matched" && r.target.to === "account"))
    && (!q || r.name.toLowerCase().includes(q.toLowerCase()))), [rows, filter, q]);
  const accOpts = accounts.filter((a) => !a.archived);
  const customers = found.data.parties.filter((p) => p.kind === "customer"), vendors = found.data.parties.filter((p) => p.kind === "vendor");
  const docsOf = (name: string, kind: "invoice" | "bill") => found.data.docs.filter((d) => d.kind === kind && d.party.toLowerCase() === name.toLowerCase());
  const balanced = checks.difference === 0;
  const pick = (r: Row) => (
    <SelectField aria-label={`Where ${r.name} goes`} className={`${field} py-1`} value={enc(r.target)} onChange={(e) => setTarget(r.key, dec(e.target.value))}>
      <optgroup label="Create a new account">{types.flatMap((t) => t.subs.filter((s) => s.id !== "receivable" && s.id !== "payable").map((s) => <option key={`${t.id}:${s.id}`} value={`new:${t.id}:${s.id}`}>New · {t.label} · {s.label}</option>))}</optgroup>
      <optgroup label="Use an account already here">{accOpts.map((a) => <option key={a.id} value={`acc:${a.id}`}>{a.code} {a.name}</option>)}</optgroup>
      <optgroup label="Not an account"><option value="customer">A customer (owes us)</option><option value="vendor">A vendor (we owe them)</option><option value="skip">Skip</option></optgroup>
    </SelectField>
  );
  return (
    <>
      <section className={`${card} p-4 md:p-6 space-y-3`}>
        <h2 className="font-semibold">What was found</h2>
        <ul className="divide-y rounded-xl border">{found.files.map((f) => (
          <li key={f.key} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1"><span className="font-medium break-all">{f.file}</span>{f.sheet !== f.file && <span className="text-muted-foreground"> · {f.sheet}</span>}
              <span className="block text-xs text-muted-foreground">{f.rows} rows{f.columns.length ? ` · ${f.columns.slice(0, 5).join(" · ")}` : ""}</span></span>
            <SelectField aria-label={`What ${f.file} holds`} className={`${field} w-auto`} value={f.kind} disabled={busy} onChange={(e) => setKind(f.key, e.target.value as FileKind)}>
              {FILE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </SelectField>
          </li>))}</ul>
        {found.warnings.map((w, i) => <p key={i} className="text-xs text-muted-foreground">{w}</p>)}
      </section>

      <section className={`${card} p-4 md:p-6 space-y-4`}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Debits" value={inr(checks.debit)} />
          <Stat label="Credits" value={inr(checks.credit)} />
          <Stat label={`${checks.customers} customers owe`} value={inr(checks.receivable)} sub={`${checks.invoices} unpaid invoices`} />
          <Stat label={`You owe ${checks.vendors} vendors`} value={inr(checks.payable)} sub={`${checks.bills} unpaid bills`} />
        </div>
        <p className={`flex items-start gap-1.5 text-sm ${balanced ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400"}`}>
          {balanced ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}
          {balanced ? "Debits equal credits." : `Debits and credits differ by ${inr(Math.abs(checks.difference))}.`}</p>
        {checks.notes.length > 0 && <ul className="space-y-1.5 text-sm">{checks.notes.map((n, i) => <li key={i} className="flex gap-1.5 text-muted-foreground"><span aria-hidden>•</span>{n}</li>)}</ul>}
      </section>

      <section className={`${card} p-4 md:p-6 space-y-3`}>
        <div role="tablist" className="flex gap-1 rounded-xl border p-1 w-fit max-w-full overflow-x-auto">
          {([["accounts", `Accounts (${rows.length})`], ["customers", `Customers (${customers.length})`], ["vendors", `Vendors (${vendors.length})`]] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`px-3 py-1.5 rounded-lg text-sm whitespace-nowrap ${tab === id ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:bg-muted"}`}>{label}</button>))}
        </div>
        {tab === "accounts" ? (
          <>
            <div className="flex flex-wrap gap-2 items-center">
              <input aria-label="Search accounts" className={`${field} sm:w-64`} placeholder="Search accounts" value={q} onChange={(e) => setQ(e.target.value)} />
              {([["all", "All"], ["check", `To check (${rows.filter((r) => r.guessed).length})`], ["new", "New"], ["matched", "Existing"]] as const).map(([id, label]) => (
                <button key={id} onClick={() => setFilter(id)} className={`px-2.5 py-1 rounded-full text-xs border ${filter === id ? "bg-indigo-600 text-white border-indigo-600" : "hover:bg-muted"}`}>{label}</button>))}
            </div>
            <ul className="sm:hidden divide-y">{shown.slice(0, 400).map((r) => (
              <li key={r.key} className={`py-2.5 space-y-1.5 ${r.target.to === "skip" ? "opacity-50" : ""}`}>
                <div className="flex items-start gap-2 text-sm">
                  <span className="min-w-0 flex-1"><span className="font-medium break-words">{r.name}</span>{r.guessed && <span className="ml-1.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-medium">guessed</span>}
                    {r.group && <span className="block text-xs text-muted-foreground">{r.group}</span>}</span>
                  <span className="tabular-nums whitespace-nowrap">{drcr(r.opening)}</span>
                </div>
                {pick(r)}
              </li>))}</ul>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="py-2 px-2 font-medium">Their account</th><th className="py-2 px-2 font-medium">Their group</th><th className="py-2 px-2 font-medium text-right">Balance</th><th className="py-2 px-2 font-medium">Goes to</th></tr></thead>
                <tbody className="divide-y">{shown.slice(0, 400).map((r) => (
                  <tr key={r.key} className={r.target.to === "skip" ? "opacity-50" : ""}>
                    <td className="py-1.5 px-2"><span className="font-medium">{r.name}</span>{r.guessed && <span className="ml-1.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-medium">guessed</span>}</td>
                    <td className="py-1.5 px-2 text-muted-foreground">{r.group || "–"}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">{drcr(r.opening)}</td>
                    <td className="py-1.5 px-2">
                      {pick(r)}
                    </td>
                  </tr>))}</tbody>
              </table>
              {shown.length > 400 && <p className="text-xs text-muted-foreground px-2 py-2">Showing 400 of {shown.length}. Search to find the rest.</p>}
              {!shown.length && <p className="text-sm text-muted-foreground px-2 py-4">No accounts here.</p>}
            </div>
          </>
        ) : (
          <Parties list={tab === "customers" ? customers : vendors} docs={(n) => docsOf(n, tab === "customers" ? "invoice" : "bill")} kind={tab === "customers" ? "invoices" : "bills"} />
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button className={btnPrimary} disabled={busy} onClick={onImport}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}Import into the books</button>
        <span className="text-xs text-muted-foreground">You can undo the import afterwards.</span>
      </div>
    </>
  );
}

function Parties({ list, docs, kind }: { list: MData["parties"]; docs: (name: string) => MData["docs"]; kind: string }) {
  if (!list.length) return <p className="text-sm text-muted-foreground py-4">None in these files.</p>;
  return (
    <div className="overflow-x-auto -mx-4 md:mx-0">
      <table className="w-full text-sm min-w-[560px]">
        <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="py-2 px-4 md:px-2 font-medium">Name</th><th className="py-2 px-2 font-medium">GSTIN</th><th className="py-2 px-2 font-medium">Unpaid {kind}</th><th className="py-2 px-2 font-medium text-right">Balance</th></tr></thead>
        <tbody className="divide-y">{list.slice(0, 300).map((p) => {
          const ds = docs(p.name), sum = ds.reduce((s, d) => s + d.balance, 0);
          const bal = p.balance ?? sum;
          return (
            <tr key={p.name}>
              <td className="py-1.5 px-4 md:px-2 font-medium">{p.name}</td>
              <td className="py-1.5 px-2 text-muted-foreground tabular-nums">{p.gstin || "–"}</td>
              <td className="py-1.5 px-2 text-muted-foreground">{ds.length ? ds.slice(0, 3).map((d) => d.number).join(", ") + (ds.length > 3 ? ` +${ds.length - 3}` : "") : "–"}</td>
              <td className={`py-1.5 px-2 text-right tabular-nums ${bal < 0 ? "text-amber-700 dark:text-amber-400" : ""}`}>{bal ? inr(Math.abs(bal)) : "–"}{bal < 0 ? " advance" : ""}</td>
            </tr>);
        })}</tbody>
      </table>
      {list.length > 300 && <p className="text-xs text-muted-foreground px-2 py-2">Showing 300 of {list.length}.</p>}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="font-semibold tabular-nums mt-0.5">{value}</p>{sub && <p className="text-xs text-muted-foreground">{sub}</p>}</div>;
}

function Done({ done, startDate, onUndo, onAgain }: { done: { id: string; summary: Record<string, number> }; startDate: string; onUndo: () => void; onAgain: () => void }) {
  const s = done.summary;
  return (
    <section className={`${card} p-4 md:p-6 space-y-4`}>
      <div className="flex items-start gap-2"><CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
        <div><h2 className="font-semibold">Your books are in</h2><p className="text-sm text-muted-foreground">Books start on {fmtDate(startDate)}.</p></div></div>
      <ul className="grid sm:grid-cols-2 gap-2 text-sm">
        <li className="rounded-xl border p-3">{s.accounts} accounts with opening balances ({s.newAccounts} new)</li>
        <li className="rounded-xl border p-3">{s.customers} customers ({s.newCustomers} new) · {s.invoices} unpaid invoices · {inr(s.receivable)}</li>
        <li className="rounded-xl border p-3">{s.vendors} vendors ({s.newVendors} new) · {s.bills} unpaid bills · {inr(s.payable)}</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Link href="/accounts/reports?tab=bs" className={btnPrimary}>Check the balance sheet</Link>
        <Link href="/accounts/chart" className={btnGhost}>Chart of accounts</Link>
        <Link href="/accounts/customers" className={btnGhost}>Customers</Link>
        <Link href="/accounts/vendors" className={btnGhost}>Vendors</Link>
        <button className={btnGhost} onClick={onUndo}><RotateCcw className="w-4 h-4" />Undo this import</button>
        <button className={btnGhost} onClick={onAgain}>Import more</button>
      </div>
    </section>
  );
}
