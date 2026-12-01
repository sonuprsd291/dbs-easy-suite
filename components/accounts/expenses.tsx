"use client";

import { rememberRecordOrder, useShortcutActions } from "@/components/shortcuts/shortcuts";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Paperclip, Plus, ReceiptText, Search } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { CsvButton, Page, PageHead, api, btnGhost, btnPrimary, card, csvMoney, downloadCsv, field, fmtDate, inr, presets, useAcMeta } from "./shared";
import { SelectField } from "@/components/ui/select-field";

export type BillRow = {
  id: string; kind: "bill" | "expense"; number: string; vendorName: string; billNo: string | null; date: string; dueDate: string | null;
  items: { description: string; accountId: string; amount: number; gstRate: number }[]; taxable: number; cgst: number; sgst: number; igst: number; total: number;
  paid: number; due: number; overdue: boolean; status: "open" | "partial" | "paid" | "void"; attachments: { id: string }[]; createdBy: string | null; paidFromAccountId: string | null;
};

export function BillStatus({ b }: { b: Pick<BillRow, "status" | "overdue" | "kind"> }) {
  const [label, cls] = b.status === "void" ? ["Void", "bg-muted text-muted-foreground line-through"]
    : b.status === "paid" ? [b.kind === "expense" ? "Paid" : "Paid", "bg-green-500/10 text-green-700 dark:text-green-400"]
    : b.overdue ? ["Overdue", "bg-red-500/10 text-red-600 dark:text-red-400"]
    : b.status === "partial" ? ["Part paid", "bg-amber-500/10 text-amber-700 dark:text-amber-400"] : ["To pay", "bg-blue-500/10 text-blue-700 dark:text-blue-400"];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>{label}</span>;
}

/** Expenses or Bills list, with the columns Zoho Books shows for each. */
export function ExpensesList({ kind }: { kind: "expense" | "bill" }) {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta } = useAcMeta();
  const staff = meta?.role === "staff";
  const isBill = kind === "bill";
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [period, setPeriod] = useState(sp.get("period") ?? "all");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<BillRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState("");
  const range = presets().find((p) => p.id === period);

  useEffect(() => {
    const u = new URLSearchParams({ kind });
    if (status) u.set("status", status);
    if (range) { u.set("from", range.from); u.set("to", range.to); }
    api<{ bills: BillRow[]; more?: boolean }>(`/api/accounts/bills?${u}`).then((r) => { if (r.ok) { setRows(r.data.bills); setMore(!!r.data.more); rememberRecordOrder("/accounts/expenses", r.data.bills.map((b) => b.id)); } else { setErr(r.data.error ?? "Couldn't load"); setRows([]); } });
  }, [kind, status, range?.from, range?.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const acc = useMemo(() => new Map((meta?.accounts ?? []).map((a) => [a.id, a.name])), [meta]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter((b) => !t || [b.vendorName, b.number, b.billNo, ...b.items.map((i) => i.description), ...b.items.map((i) => acc.get(i.accountId))].some((x) => (x ?? "").toLowerCase().includes(t)));
  }, [rows, q, acc]);
  const live = shown.filter((b) => b.status !== "void");
  const total = live.reduce((s, b) => s + b.total, 0), due = live.reduce((s, b) => s + b.due, 0);
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  const account = (b: BillRow) => b.items.length > 1 ? "Split" : acc.get(b.items[0]?.accountId) ?? "";
  const canAdd = meta?.role === "accountant" || (staff && !isBill);
  const newHref = isBill ? "/accounts/expenses/new?kind=bill" : "/accounts/expenses/new";
  useShortcutActions({ new: () => router.push(newHref) });

  function csv() {
    downloadCsv(isBill ? "bills.csv" : "expenses.csv", isBill
      ? [["Date", "Bill#", "Reference#", "Vendor Name", "Status", "Due Date", "Amount", "Balance Due", "Account", "CGST", "SGST", "IGST"],
        ...shown.map((b) => [b.date, b.billNo, b.number, b.vendorName, b.status, b.dueDate, csvMoney(b.total), csvMoney(b.due), account(b), csvMoney(b.cgst), csvMoney(b.sgst), csvMoney(b.igst)])]
      : [["Date", "Expense Account", "Reference#", "Vendor Name", "Paid Through", "Status", "Amount", "Taxable", "CGST", "SGST", "IGST", "Notes"],
        ...shown.map((b) => [b.date, account(b), b.billNo || b.number, b.vendorName, acc.get(b.paidFromAccountId ?? "") ?? "", b.status, csvMoney(b.total), csvMoney(b.taxable), csvMoney(b.cgst), csvMoney(b.sgst), csvMoney(b.igst), b.items.map((i) => i.description).filter(Boolean).join("; ")])]);
  }
  const th = "px-3 py-2.5 font-medium";

  return (
    <Page wide>
      <PageHead title={staff ? "My expenses" : isBill ? "Bills" : "Expenses"} sub={staff ? "What you spent for the business, with receipts." : isBill ? "Vendor bills to pay later, with GST and TDS." : "Spending already paid: rent, travel, software, salaries…"}>
        {!staff && <CsvButton onClick={csv} />}
        {canAdd && <Link href={newHref} className={btnPrimary}><Plus className="w-4 h-4" /> New {isBill ? "bill" : "expense"}</Link>}
      </PageHead>

      <div className="flex flex-wrap gap-2">
        <label className="relative flex-1 min-w-[200px]"><span className="sr-only">Search</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input className={field + " !py-2 pl-9"} placeholder={isBill ? "Search vendor, bill# or item" : "Search vendor, account or reference"} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <SelectField aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{isBill ? "All bills" : "All expenses"}</option>
          {isBill && <><option value="unpaid">Unpaid</option><option value="overdue">Overdue</option><option value="partial">Partially paid</option></>}
          <option value="paid">Paid</option><option value="void">Void</option>
        </SelectField>
        <SelectField aria-label="Period" className={sel} value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">Any date</option>{presets().map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </SelectField>
      </div>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      {more && <p className="text-sm text-amber-700 dark:text-amber-400">Showing the latest 500. Pick a period or search to find older ones.</p>}

      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : shown.length === 0 ? (
        <div className={card}>
          <EmptyState icon={ReceiptText} title={rows.length ? "Nothing matches" : isBill ? "No bills yet" : "No expenses yet"} text={rows.length ? "Try other filters." : isBill ? "Record bills from suppliers, landlords and freelancers, and pay them later with TDS held back." : "Add rent, salaries, software, travel… Snap the receipt and it's kept with the entry."}>
            {!rows.length && canAdd && <Link href={newHref} className={btnPrimary}><Plus className="w-4 h-4" /> New {isBill ? "bill" : "expense"}</Link>}
          </EmptyState>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{live.length} {isBill ? `bill${live.length === 1 ? "" : "s"}` : `expense${live.length === 1 ? "" : "s"}`} · {inr(total)}{due ? <> · <span className="text-foreground font-medium">{inr(due)} balance due</span></> : null}</p>
          <div className={`${card} overflow-x-auto hidden md:block`}>
            <table className="w-full text-sm min-w-[760px]">
              <thead className="bg-muted/40 text-xs text-muted-foreground uppercase tracking-wide"><tr className="text-left">
                <th className={`${th} pl-4`}>Date</th>
                {isBill ? <><th className={th}>Bill#</th><th className={th}>Reference#</th><th className={th}>Vendor name</th><th className={th}>Status</th><th className={th}>Due date</th><th className={`${th} text-right`}>Amount</th><th className={`${th} text-right pr-4`}>Balance due</th></>
                  : <><th className={th}>Expense account</th><th className={th}>Reference#</th><th className={th}>Vendor name</th><th className={th}>Paid through</th><th className={th}>Status</th><th className={`${th} text-right pr-4`}>Amount</th></>}
              </tr></thead>
              <tbody className="divide-y">
                {shown.map((b) => (
                  <tr key={b.id} className="hover:bg-muted/30 cursor-pointer" onClick={() => router.push(`/accounts/expenses/${b.id}`)}>
                    <td className="px-3 pl-4 py-2.5 whitespace-nowrap">{fmtDate(b.date)}</td>
                    {isBill ? <>
                      <td className="px-3 py-2.5"><Link href={`/accounts/expenses/${b.id}`} onClick={(e) => e.stopPropagation()} className="text-indigo-600 hover:underline">{b.billNo || "–"}</Link></td>
                      <td className="px-3 py-2.5 text-muted-foreground">{b.number}</td>
                      <td className="px-3 py-2.5 font-medium truncate max-w-[220px]">{b.vendorName}</td>
                      <td className="px-3 py-2.5"><BillStatus b={b} /></td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(b.dueDate)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{inr(b.total)}</td>
                      <td className="px-3 pr-4 py-2.5 text-right tabular-nums">{b.due ? inr(b.due) : inr(0)}</td>
                    </> : <>
                      <td className="px-3 py-2.5"><Link href={`/accounts/expenses/${b.id}`} onClick={(e) => e.stopPropagation()} className="text-indigo-600 hover:underline">{account(b)}</Link>
                        {b.items[0]?.description && <span className="block text-xs text-muted-foreground truncate max-w-[220px]">{b.items[0].description}</span>}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{b.billNo || b.number}</td>
                      <td className="px-3 py-2.5 truncate max-w-[200px]">{b.vendorName}</td>
                      <td className="px-3 py-2.5 text-muted-foreground truncate max-w-[160px]">{acc.get(b.paidFromAccountId ?? "") ?? "–"}</td>
                      <td className="px-3 py-2.5"><span className="flex items-center gap-1.5"><BillStatus b={b} />{b.attachments.length > 0 && <Paperclip className="w-3.5 h-3.5 text-muted-foreground" aria-label="Has receipt" />}</span></td>
                      <td className="px-3 pr-4 py-2.5 text-right tabular-nums font-medium">{inr(b.total)}</td>
                    </>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="md:hidden space-y-2">
            {shown.map((b) => (
              <li key={b.id}><Link href={`/accounts/expenses/${b.id}`} className={`${card} p-3.5 flex gap-3`}>
                <div className="min-w-0 mr-auto"><p className="font-medium truncate">{isBill ? b.vendorName : account(b)}</p>
                  <p className="text-xs text-muted-foreground truncate">{fmtDate(b.date)} · {isBill ? (b.billNo || b.number) : b.vendorName}</p>
                  <div className="mt-1.5 flex items-center gap-1.5">{isBill || b.status === "void" ? <BillStatus b={b} /> : null}{b.attachments.length > 0 && <Paperclip className="w-3.5 h-3.5 text-muted-foreground" />}</div></div>
                <div className="text-right"><p className="font-semibold tabular-nums">{inr(b.total)}</p>{b.due > 0 && <p className="text-xs text-muted-foreground">{inr(b.due)} due</p>}</div>
              </Link></li>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}
