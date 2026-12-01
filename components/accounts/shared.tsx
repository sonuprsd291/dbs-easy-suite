"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { formatINR } from "@/lib/gst";
import { api, btnGhost, btnPrimary, field, Toast as BaseToast } from "@/components/invoices/shared";
import { SelectField } from "@/components/ui/select-field";

export { api, btnGhost, btnPrimary, field, fmtDate, Portal, Shell, useConfirm } from "@/components/invoices/shared";

/** The shared toast, with a steady close handler so a success message still fades while the page re-renders. */
export function Toast({ msg, onClose }: { msg: { ok: boolean; text: string } | null; onClose: () => void }) {
  const ref = useRef(onClose);
  useEffect(() => { ref.current = onClose; }, [onClose]);
  const close = useCallback(() => ref.current(), []);
  return <BaseToast msg={msg} onClose={close} />;
}

export type AcType = "asset" | "liability" | "equity" | "income" | "expense";
export type AccLite = { id: string; code: string; name: string; type: AcType; sub: string; sysKey: string | null; archived: boolean; last4?: string | null };
export type VendorLite = { id: string; name: string; gstin: string | null; state: string | null; tdsSection: string | null; tdsRate: number };
export type Meta = {
  role: "accountant" | "staff" | "viewer"; me: { id: string; name: string };
  accounts: AccLite[]; vendors: VendorLite[]; types: { id: AcType; label: string; subs: { id: string; label: string }[] }[];
  tdsSections: { id: string; label: string; rate: number }[]; settings: { startDate: string; lockDate: string; depositAccountId: string }; sellerState: string;
};
export type Msg = { ok: boolean; text: string } | null;

let cache: Meta | null = null;
let failed: string | null = null;
let inflight: Promise<Meta | null> | null = null;
const listeners = new Set<() => void>();
async function loadMeta(force = false): Promise<Meta | null> {
  if (cache && !force) return cache;
  if (!inflight || force) inflight = api<Meta>("/api/accounts/meta").then((r) => {
    cache = r.ok ? r.data : cache; failed = r.ok ? null : r.data?.error ?? "Couldn't load Accounts";
    inflight = null; listeners.forEach((f) => f()); return cache;
  }).catch(() => { failed = "Couldn't reach the server"; inflight = null; listeners.forEach((f) => f()); return cache; });
  return inflight;
}
/** Chart, vendors, role and settings, shared by every Accounts screen (fetched once, refreshed on demand). */
export function useAcMeta() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); listeners.add(f); loadMeta().then(f); return () => { listeners.delete(f); }; }, []);
  const refresh = useCallback(() => loadMeta(true), []);
  return { meta: cache, error: cache ? null : failed, refresh };
}

/** Where money goes or comes from unless the user picks: the chosen deposit account, else the main bank, else any bank or cash. */
export function defaultMoneyAccount(meta: Meta | null): string {
  if (!meta) return "";
  const live = meta.accounts.filter((a) => !a.archived && isMoney(a));
  return live.find((a) => a.id === meta.settings.depositAccountId)?.id ?? live.find((a) => a.sysKey === "bank")?.id ?? live.find((a) => a.sub === "bank")?.id ?? live[0]?.id ?? "";
}
/** How an account reads in a list: its name, plus the last digits of the account number when it has one. */
export const accLabel = (a: Pick<AccLite, "name" | "last4">) => (a.last4 ? `${a.name} ••${a.last4}` : a.name);

/** Loading or error panel for a page whose data hasn't arrived; offers a retry when it failed. */
export function Loading({ error, retry, h = "h-64" }: { error?: string | null; retry?: () => void; h?: string }) {
  if (!error) return <div className={`skeleton ${h} rounded-2xl`} />;
  return (
    <div role="alert" className={`${card} p-5 flex flex-wrap items-center gap-3`}>
      <p className="text-sm mr-auto">{error}</p>
      {retry && <button type="button" className={btnPrimary} onClick={retry}>Try again</button>}
    </div>
  );
}

export const inr = (p: number, decimals = true) => formatINR(p, { decimals });
/** Money in a table cell: negatives in brackets, zero as a dash. */
export function Amt({ v, dash = true, className = "" }: { v: number; dash?: boolean; className?: string }) {
  if (!v && dash) return <span className={`text-muted-foreground ${className}`}>–</span>;
  return <span className={`tabular-nums ${v < 0 ? "text-red-600 dark:text-red-400" : ""} ${className}`}>{v < 0 ? `(${inr(-v)})` : inr(v)}</span>;
}
export const rupeesIn = (v: string) => { const n = Number(String(v).replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
/** A typed amount as paise, or null when it isn't a plain non-negative amount ("1,0o0", "-5"). Blank is 0. */
export const paiseIn = (v: string): number | null => { if (!String(v).trim()) return 0; const n = rupeesIn(v); return Number.isFinite(n) && n >= 0 ? n : null; };
export const toRupees = (p: number) => (p ? (p / 100).toString() : "");

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function fyOf(date: string): [string, string] {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)), s = m >= 4 ? y : y - 1;
  return [`${s}-04-01`, `${s + 1}-03-31`];
}
export const fyLabel = (from: string) => `FY ${from.slice(0, 4)}-${String((Number(from.slice(0, 4)) + 1) % 100).padStart(2, "0")}`;

/** Quick periods for reports, plus custom dates. */
export function presets(): { id: string; label: string; from: string; to: string }[] {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth();
  const [fs, fe] = fyOf(ymd(t));
  const lfs = `${Number(fs.slice(0, 4)) - 1}-04-01`, lfe = `${fs.slice(0, 4)}-03-31`;
  const q = Math.floor(((m + 9) % 12) / 3); // FY quarter 0..3
  const qs = new Date(Number(fs.slice(0, 4)), 3 + q * 3, 1), qe = new Date(qs.getFullYear(), qs.getMonth() + 3, 0);
  return [
    { id: "month", label: "This month", from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) },
    { id: "lastmonth", label: "Last month", from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) },
    { id: "quarter", label: "This quarter", from: ymd(qs), to: ymd(qe) },
    { id: "fy", label: `This year (${fyLabel(fs)})`, from: fs, to: fe },
    { id: "lastfy", label: `Last year (${fyLabel(lfs)})`, from: lfs, to: lfe },
  ];
}

export function PeriodPicker({ from, to, onChange, single }: { from: string; to: string; onChange: (from: string, to: string) => void; single?: boolean }) {
  const ps = presets();
  const cur = single ? "" : ps.find((p) => p.from === from && p.to === to)?.id ?? "custom";
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {single ? (
        <label className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">As on</span>
          <input type="date" className={sel} value={to} onChange={(e) => e.target.value && onChange(e.target.value, e.target.value)} /></label>
      ) : (
        <>
          <SelectField aria-label="Period" className={sel} value={cur} onChange={(e) => { const p = ps.find((x) => x.id === e.target.value); if (p) onChange(p.from, p.to); }}>
            {ps.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option value="custom">Custom dates</option>
          </SelectField>
          <input aria-label="From" type="date" className={sel} value={from} max={to} onChange={(e) => e.target.value && onChange(e.target.value, to)} />
          <span className="text-muted-foreground text-sm">to</span>
          <input aria-label="To" type="date" className={sel} value={to} min={from} onChange={(e) => e.target.value && onChange(from, e.target.value)} />
        </>
      )}
    </div>
  );
}

/** Pick an account from the chart, grouped by type. */
export function AccountSelect({ accounts, value, onChange, filter, placeholder = "Choose an account", className = "", ariaLabel, disabled }: {
  accounts: AccLite[]; value: string; onChange: (id: string) => void; filter?: (a: AccLite) => boolean; placeholder?: string; className?: string; ariaLabel?: string; disabled?: boolean;
}) {
  const list = accounts.filter((a) => (!a.archived || a.id === value) && (!filter || filter(a)));
  const groups: [AcType, string][] = [["expense", "Expenses"], ["income", "Income"], ["asset", "Assets"], ["liability", "Liabilities"], ["equity", "Equity"]];
  return (
    <SelectField aria-label={ariaLabel} disabled={disabled} className={`${field} ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {groups.map(([t, label]) => {
        const xs = list.filter((a) => a.type === t);
        return xs.length ? <optgroup key={t} label={label}>{xs.map((a) => <option key={a.id} value={a.id}>{accLabel(a)}</option>)}</optgroup> : null;
      })}
    </SelectField>
  );
}
export const isMoney = (a: AccLite) => a.sub === "bank" || a.sub === "cash" || a.sub === "credit_card";

export function PageHead({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="mr-auto min-w-0"><h1 className="text-2xl font-bold">{title}</h1>{sub && <p className="text-sm text-muted-foreground">{sub}</p>}</div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
export const Page = ({ children, wide }: { children: React.ReactNode; wide?: boolean }) => (
  <div className="page flex-1 overflow-y-auto"><div className={`${wide ? "max-w-6xl" : "max-w-5xl"} mx-auto w-full p-4 md:p-8 space-y-5 pb-28 lg:pb-8`}>{children}</div></div>
);
export const card = "rounded-2xl border bg-card";

/** Save a table as CSV (for the CA or a spreadsheet). Formula-looking cells are neutralised. */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: unknown) => { let s = v === null || v === undefined ? "" : String(v); if (/^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const csvMoney = (p: number) => (p / 100).toFixed(2);
export function CsvButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className={btnGhost} onClick={onClick}><Download className="w-4 h-4" /> CSV</button>;
}

export const KIND_LABEL: Record<string, string> = {
  invoice: "Invoice", receipt: "Payment received", bill: "Bill", expense: "Expense", payment: "Bill payment", manual: "Journal",
  transfer: "Transfer", opening: "Opening balance", stock: "Stock", bank: "Bank entry", gst: "GST payment", tds: "TDS deposit",
};
/** Where an entry came from, as a link when it has a page. */
export function sourceHref(j: { refType: string | null; refId: string | null; id?: string; journalId?: string }) {
  if (j.refType === "invoice") return `/invoicing/invoices/${j.refId}`;
  if (j.refType === "bill") return `/accounts/expenses/${j.refId}`;
  if (j.refType === "stock") return `/inventory/history?group=${j.refId}`;
  return `/accounts/journals/${j.journalId ?? j.id}`;
}
export function EntryLink({ j, children }: { j: Parameters<typeof sourceHref>[0]; children: React.ReactNode }) {
  return <Link href={sourceHref(j)} className="hover:underline">{children}</Link>;
}

export function NoAccess() {
  return <Page><p className="text-sm text-muted-foreground">You can add your own expenses in Accounts. Ask an accountant for the rest.</p></Page>;
}

/** Pages for accountants and viewers: staff (who only add their own expenses) see a short note instead. */
export function ReadGate({ children }: { children: React.ReactNode }) {
  const { meta, error, refresh } = useAcMeta();
  if (!meta) return <Page><Loading error={error} retry={refresh} /></Page>;
  return meta.role === "staff" ? <NoAccess /> : <>{children}</>;
}
