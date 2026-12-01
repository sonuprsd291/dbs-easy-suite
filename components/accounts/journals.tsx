"use client";

import { rememberRecordOrder, useShortcutActions } from "@/components/shortcuts/shortcuts";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, Plus, Search, Trash2, X } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { Loading,
  AccountSelect, KIND_LABEL, Page, PageHead, PeriodPicker, Toast, api, btnGhost, btnPrimary, card, field, fmtDate, fyOf, inr, rupeesIn, sourceHref, toRupees, today,
  useAcMeta, useConfirm, type Msg,
} from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Row = { id: string; number: string | null; date: string; kind: string; narration: string | null; total: number; accounts: string; refType: string | null; refId: string | null };

export function JournalsList() {
  const router = useRouter();
  const { meta } = useAcMeta();
  const [fy] = useState(() => fyOf(today()));
  const [from, setFrom] = useState(fy[0]);
  const [to, setTo] = useState(fy[1]);
  const sp = useSearchParams();
  const [kind, setKind] = useState(sp.get("kind") ?? "manual");
  const [q, setQ] = useState("");
  const [qq, setQq] = useState("");
  const [d, setD] = useState<{ rows: Row[]; count: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [offset, setOffset] = useState(0);
  useEffect(() => { const t = setTimeout(() => setQq(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    const u = new URLSearchParams({ from, to, offset: String(offset) });
    if (kind) u.set("kind", kind);
    if (qq.trim()) u.set("q", qq.trim());
    api<{ rows: Row[]; count: number }>(`/api/accounts/journals?${u}`).then((r) => {
      if (!r.ok) { setErr(r.data.error ?? "Couldn't load"); return; }
      setErr(null); setD(r.data); rememberRecordOrder("/accounts/journals", r.data.rows.map((x) => x.id));
    });
  }, [from, to, kind, qq, offset, tick]);
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  useShortcutActions({ new: () => router.push("/accounts/journals/new") });
  return (
    <Page wide>
      <PageHead title={kind === "manual" ? "Manual journals" : "Journal report"} sub={kind === "manual" ? "Entries made by hand: owner's money, depreciation, salaries due, corrections." : "Every entry in the books, newest first. Invoices, payments, bills and expenses add theirs automatically."}>
        {meta?.role === "accountant" && <Link href="/accounts/journals/new" className={btnPrimary}><Plus className="w-4 h-4" /> Journal entry</Link>}
      </PageHead>
      <div className="flex flex-wrap gap-2 items-center">
        <PeriodPicker from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); setOffset(0); }} />
        <SelectField aria-label="Kind" className={sel} value={kind} onChange={(e) => { setKind(e.target.value); setOffset(0); }}><option value="">All entries (journal report)</option>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
        <label className="relative flex-1 min-w-[180px]"><span className="sr-only">Search</span><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input aria-label="Search narration, number, party" className={field + " !py-2 pl-9"} placeholder="Search narration, number, party" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} /></label>
      </div>
      {!d ? <Loading error={err} retry={() => setTick((n) => n + 1)} /> : !d.rows.length ? <div className={card}><EmptyState icon={BookOpen} title="No entries" text="Nothing in this period." /></div> : (
        <>
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full text-sm min-w-[640px]">
              <thead className="bg-muted/40 text-xs text-muted-foreground"><tr className="text-left">
                <th className="px-4 py-2.5 font-medium">Date</th><th className="px-3 py-2.5 font-medium">Entry</th><th className="px-3 py-2.5 font-medium">Accounts</th><th className="px-4 py-2.5 font-medium text-right">Amount</th></tr></thead>
              <tbody className="divide-y">
                {d.rows.map((j) => (
                  <tr key={j.id} className="hover:bg-muted/30 cursor-pointer" onClick={() => router.push(`/accounts/journals/${j.id}`)}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(j.date)}</td>
                    <td className="px-3 py-2.5 max-w-[320px]"><Link href={`/accounts/journals/${j.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-medium">{j.narration ?? KIND_LABEL[j.kind]}</Link>
                      <span className="block text-xs text-muted-foreground">{KIND_LABEL[j.kind] ?? j.kind}{j.number ? ` · ${j.number}` : ""}</span></td>
                    <td className="px-3 py-2.5 text-muted-foreground truncate max-w-[260px]">{j.accounts}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{inr(j.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="mr-auto">{offset + 1}–{offset + d.rows.length} of {d.count}</span>
            <button className={btnGhost} disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 100))}>Newer</button>
            <button className={btnGhost} disabled={offset + d.rows.length >= d.count} onClick={() => setOffset(offset + 100)}>Older</button>
          </div>
        </>
      )}
    </Page>
  );
}

type JLine = { accountId: string; debit: string; credit: string; memo: string; partyName: string };
type Journal = {
  id: string; number: string | null; date: string; kind: string; src: string | null; refType: string | null; refId: string | null; narration: string | null; editable: boolean;
  lines: { id: string; accountId: string; accountName: string; accountCode: string; debit: number; credit: number; partyName: string | null; memo: string | null }[]; total: number;
};
const blank = (): JLine => ({ accountId: "", debit: "", credit: "", memo: "", partyName: "" });

export function JournalPage({ id }: { id: string | null }) {
  const router = useRouter();
  const { meta } = useAcMeta();
  const { confirm, dialog } = useConfirm();
  const [j, setJ] = useState<Journal | null>(null);
  const [editing, setEditing] = useState(!id);
  const [date, setDate] = useState(today());
  const [narration, setNarration] = useState("");
  const [lines, setLines] = useState<JLine[]>([blank(), blank()]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => {
    if (!id) return;
    api<Journal>(`/api/accounts/journals/${id}`).then((r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Not found" }); return; }
      setJ(r.data); setDate(r.data.date); setNarration(r.data.narration ?? "");
      setLines(r.data.lines.map((l) => ({ accountId: l.accountId, debit: toRupees(l.debit), credit: toRupees(l.credit), memo: l.memo ?? "", partyName: l.partyName ?? "" })));
    });
  }, [id]);
  const dr = useMemo(() => lines.reduce((s, l) => s + (rupeesIn(l.debit || "0") || 0), 0), [lines]);
  const cr = useMemo(() => lines.reduce((s, l) => s + (rupeesIn(l.credit || "0") || 0), 0), [lines]);
  const setLine = (i: number, p: Partial<JLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const acc = (aid: string) => meta?.accounts.find((a) => a.id === aid);

  async function save() {
    setBusy(true);
    const body = { date, narration, lines: lines.map((l) => ({ accountId: l.accountId, debit: rupeesIn(l.debit || "0") || 0, credit: rupeesIn(l.credit || "0") || 0, memo: l.memo, partyName: l.partyName })) };
    const r = await api<Journal>(id ? `/api/accounts/journals/${id}` : "/api/accounts/journals", { method: id ? "PATCH" : "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    if (!id) { router.push(`/accounts/journals/${r.data.id}`); return; }
    setJ({ ...r.data, editable: true }); setEditing(false); setMsg({ ok: true, text: "Saved" });
  }
  async function remove() {
    if (!j || !(await confirm({ title: "Delete this entry?", body: "It comes out of the books for good.", action: "Delete", danger: true }))) return;
    const r = await api(`/api/accounts/journals/${j.id}`, { method: "DELETE" });
    if (r.ok) router.push("/accounts/journals"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }

  useShortcutActions({
    save: () => { if (editing && !busy && dr === cr && dr) void save(); },
    new: () => router.push("/accounts/journals/new"),
    list: () => router.push("/accounts/journals"),
    edit: () => { if (j?.editable) setEditing(true); },
    delete: () => { if (j?.editable) void remove(); },
    print: () => window.print(),
  });
  if (!meta || (id && !j)) return <Page><div className="skeleton h-64 rounded-2xl" /><Toast msg={msg} onClose={() => setMsg(null)} /></Page>;
  const canWrite = meta.role === "accountant";
  return (
    <Page>
      <Link href="/accounts/journals" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Manual journals</Link>
      <PageHead title={id ? j!.narration ?? KIND_LABEL[j!.kind] : "New journal entry"} sub={j ? `${KIND_LABEL[j.kind] ?? j.kind}${j.number ? ` · ${j.number}` : ""} · ${fmtDate(j.date)}` : "For anything without its own screen: owner's money, depreciation, salaries due, corrections. Debits must equal credits."}>
        {j && j.refType && j.refType !== "account" && j.refType !== "bankline" && <Link href={sourceHref({ refType: j.refType, refId: j.refId, id: j.id })} className={btnGhost}>Open {j.refType === "invoice" ? "invoice" : "bill"}</Link>}
        {j && canWrite && j.editable && !editing && <><button className={btnGhost} onClick={() => setEditing(true)}>Edit</button><button className={btnGhost + " text-red-600"} onClick={remove}><Trash2 className="w-4 h-4" /> Delete</button></>}
      </PageHead>

      {!editing && j ? (
        <section className={`${card} overflow-x-auto`}>
          <table className="w-full text-sm min-w-[520px]">
            <thead className="bg-muted/40 text-xs text-muted-foreground"><tr className="text-left"><th className="px-4 py-2.5 font-medium">Account</th><th className="px-3 py-2.5 font-medium text-right">Debit</th><th className="px-4 py-2.5 font-medium text-right">Credit</th></tr></thead>
            <tbody className="divide-y">
              {j.lines.map((l) => (
                <tr key={l.id}><td className="px-4 py-2.5"><Link href={`/accounts/ledger/${l.accountId}`} className="font-medium hover:underline">{l.accountName}</Link>
                  {(l.partyName || l.memo) && <span className="block text-xs text-muted-foreground">{[l.partyName, l.memo].filter(Boolean).join(" · ")}</span>}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{l.debit ? inr(l.debit) : ""}</td><td className="px-4 py-2.5 text-right tabular-nums">{l.credit ? inr(l.credit) : ""}</td></tr>
              ))}
              <tr className="font-semibold bg-muted/30"><td className="px-4 py-2.5">Total</td><td className="px-3 py-2.5 text-right tabular-nums">{inr(j.total)}</td><td className="px-4 py-2.5 text-right tabular-nums">{inr(j.total)}</td></tr>
            </tbody>
          </table>
          {!j.editable && <p className="px-4 py-3 text-xs text-muted-foreground border-t">Made from {j.refType === "invoice" ? "an invoice in Invoicing" : j.refType === "bill" ? "a bill or expense" : j.kind === "opening" ? "an account's opening balance" : j.refType === "bankline" ? "a bank statement line (undo the match to remove it)" : "a document"}: it changes when that does.</p>}
        </section>
      ) : canWrite ? (
        <section className={`${card} p-4 md:p-5 space-y-4`}>
          <div className="grid sm:grid-cols-[160px_1fr] gap-3">
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Date</span><input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Narration</span><input className={field} value={narration} maxLength={500} placeholder="e.g. Depreciation for the year" onChange={(e) => setNarration(e.target.value)} /></label>
          </div>
          <ul className="space-y-2">
            {lines.map((l, i) => {
              const a = acc(l.accountId);
              return (
                <li key={i} className="rounded-xl border p-3 grid grid-cols-2 sm:grid-cols-[1.4fr_110px_110px_1fr_auto] gap-2 items-end">
                  <label className="space-y-1 col-span-2 sm:col-span-1"><span className="text-xs font-medium text-muted-foreground">Account</span>
                    <AccountSelect accounts={meta.accounts} value={l.accountId} onChange={(v) => setLine(i, { accountId: v })} ariaLabel={`Line ${i + 1} account`} /></label>
                  <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Debit ₹</span><input className={field} inputMode="decimal" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} /></label>
                  <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Credit ₹</span><input className={field} inputMode="decimal" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} /></label>
                  <label className="space-y-1 col-span-2 sm:col-span-1"><span className="text-xs font-medium text-muted-foreground">{a?.sysKey === "ar" ? "Customer" : a?.sysKey === "ap" ? "Vendor" : "Note"}</span>
                    {a?.sysKey === "ar" || a?.sysKey === "ap" ? <input className={field} value={l.partyName} maxLength={160} onChange={(e) => setLine(i, { partyName: e.target.value })} />
                      : <input className={field} value={l.memo} maxLength={200} onChange={(e) => setLine(i, { memo: e.target.value })} />}</label>
                  <button type="button" aria-label="Remove line" disabled={lines.length <= 2} className="p-2 rounded-lg hover:bg-muted disabled:opacity-30 justify-self-end" onClick={() => setLines(lines.filter((_, k) => k !== i))}><X className="w-4 h-4" /></button>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btnGhost} onClick={() => setLines([...lines, blank()])}><Plus className="w-4 h-4" /> Add line</button>
            <span className="ml-auto text-sm tabular-nums">Debits {inr(dr)} · Credits {inr(cr)}</span>
            {dr !== cr && <span className="text-sm text-red-600 tabular-nums">Off by {inr(Math.abs(dr - cr))}</span>}
          </div>
          <div className="flex gap-2"><button className={btnPrimary} disabled={busy || dr !== cr || !dr} onClick={save}>{busy ? "Saving…" : "Save entry"}</button>
            {id && <button className={btnGhost} onClick={() => setEditing(false)}>Cancel</button>}</div>
        </section>
      ) : null}
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
