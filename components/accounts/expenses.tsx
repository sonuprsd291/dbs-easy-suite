"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Paperclip, Plus, ReceiptText, Search } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { CsvButton, Page, PageHead, api, btnGhost, btnPrimary, card, csvMoney, downloadCsv, field, fmtDate, inr, presets, useAcMeta } from "./shared";

export type BillRow = {
  id: string; kind: "bill" | "expense"; number: string; vendorName: string; billNo: string | null; date: string; dueDate: string | null;
  items: { description: string; accountId: string; amount: number; gstRate: number }[]; taxable: number; cgst: number; sgst: number; igst: number; total: number;
  paid: number; due: number; overdue: boolean; status: "open" | "partial" | "paid" | "void"; attachments: { id: string }[]; createdBy: string | null;
};

export function BillStatus({ b }: { b: Pick<BillRow, "status" | "overdue" | "kind"> }) {
  const [label, cls] = b.status === "void" ? ["Void", "bg-muted text-muted-foreground line-through"]
    : b.status === "paid" ? [b.kind === "expense" ? "Paid" : "Paid", "bg-green-500/10 text-green-700 dark:text-green-400"]
    : b.overdue ? ["Overdue", "bg-red-500/10 text-red-600 dark:text-red-400"]
    : b.status === "partial" ? ["Part paid", "bg-amber-500/10 text-amber-700 dark:text-amber-400"] : ["To pay", "bg-blue-500/10 text-blue-700 dark:text-blue-400"];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>{label}</span>;
}

export function ExpensesList() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta } = useAcMeta();
  const staff = meta?.role === "staff";
  const [kind, setKind] = useState(sp.get("kind") ?? "");
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [period, setPeriod] = useState(sp.get("period") ?? "all");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<BillRow[] | null>(null);
  const [err, setErr] = useState("");
  const range = presets().find((p) => p.id === period);

  useEffect(() => {
    const u = new URLSearchParams();
    if (kind) u.set("kind", kind);
    if (status) u.set("status", status);
    if (range) { u.set("from", range.from); u.set("to", range.to); }
    api<{ bills: BillRow[] }>(`/api/accounts/bills?${u}`).then((r) => (r.ok ? setRows(r.data.bills) : (setErr(r.data.error ?? "Couldn't load"), setRows([]))));
  }, [kind, status, range?.from, range?.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const acc = useMemo(() => new Map((meta?.accounts ?? []).map((a) => [a.id, a.name])), [meta]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter((b) => !t || [b.vendorName, b.number, b.billNo, ...b.items.map((i) => i.description), ...b.items.map((i) => acc.get(i.accountId))].some((x) => (x ?? "").toLowerCase().includes(t)));
  }, [rows, q, acc]);
  const live = shown.filter((b) => b.status !== "void");
  const total = live.reduce((s, b) => s + b.total, 0), due = live.reduce((s, b) => s + b.due, 0);
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  const what = (b: BillRow) => b.items[0]?.description || acc.get(b.items[0]?.accountId) || "";

  function csv() {
    downloadCsv("expenses-and-bills.csv", [["Type", "Number", "Date", "Vendor", "Vendor bill no", "For", "Taxable", "CGST", "SGST", "IGST", "Total", "Paid", "Due", "Status"],
      ...shown.map((b) => [b.kind, b.number, b.date, b.vendorName, b.billNo, b.items.map((i) => `${acc.get(i.accountId) ?? ""}${i.description ? `: ${i.description}` : ""}`).join("; "),
        csvMoney(b.taxable), csvMoney(b.cgst), csvMoney(b.sgst), csvMoney(b.igst), csvMoney(b.total), csvMoney(b.paid), csvMoney(b.due), b.status])]);
  }

  return (
    <Page wide>
      <PageHead title={staff ? "My expenses" : "Expenses & bills"} sub={staff ? "What you spent for the business, with receipts." : "Spending paid on the spot, and vendor bills to pay later."}>
        {!staff && meta?.role === "accountant" && <Link href="/accounts/expenses/new?kind=bill" className={btnGhost}><Plus className="w-4 h-4" /> Bill</Link>}
        {meta?.role !== "viewer" && <Link href="/accounts/expenses/new" className={btnPrimary}><Plus className="w-4 h-4" /> Expense</Link>}
      </PageHead>

      <div className="flex flex-wrap gap-2">
        <label className="relative flex-1 min-w-[200px]"><span className="sr-only">Search</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={field + " !py-2 pl-9"} placeholder="Search vendor, item, account or number" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {!staff && <select aria-label="Type" className={sel} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Expenses and bills</option><option value="expense">Expenses</option><option value="bill">Bills</option></select>}
        <select aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option><option value="unpaid">To pay</option><option value="overdue">Overdue</option><option value="paid">Paid</option><option value="void">Void</option>
        </select>
        <select aria-label="Period" className={sel} value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">Any date</option>{presets().map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        {!staff && <CsvButton onClick={csv} />}
      </div>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}

      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : shown.length === 0 ? (
        <div className={card}>
          <EmptyState icon={ReceiptText} title={rows.length ? "Nothing matches" : "No expenses yet"} text={rows.length ? "Try other filters." : "Add rent, salaries, software, travel… Snap the receipt and it's kept with the entry."}>
            {!rows.length && meta?.role !== "viewer" && <Link href="/accounts/expenses/new" className={btnPrimary}><Plus className="w-4 h-4" /> Add an expense</Link>}
          </EmptyState>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{live.length} entr{live.length === 1 ? "y" : "ies"} · {inr(total)}{due ? <> · <span className="text-foreground font-medium">{inr(due)} to pay</span></> : null}</p>
          <div className={`${card} overflow-hidden hidden md:block`}>
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground"><tr className="text-left">
                <th className="px-4 py-2.5 font-medium">Date</th><th className="px-3 py-2.5 font-medium">Vendor / for</th><th className="px-3 py-2.5 font-medium">Account</th>
                <th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium text-right">Amount</th><th className="px-4 py-2.5 font-medium text-right">Due</th>
              </tr></thead>
              <tbody className="divide-y">
                {shown.map((b) => (
                  <tr key={b.id} className="hover:bg-muted/30 cursor-pointer" onClick={() => router.push(`/accounts/expenses/${b.id}`)}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(b.date)}</td>
                    <td className="px-3 py-2.5 max-w-[280px]"><Link href={`/accounts/expenses/${b.id}`} className="block font-medium truncate" onClick={(e) => e.stopPropagation()}>{b.vendorName}</Link>
                      <span className="block text-xs text-muted-foreground truncate">{[b.kind === "bill" ? "Bill" : "Expense", b.billNo, what(b)].filter(Boolean).join(" · ")}</span></td>
                    <td className="px-3 py-2.5 text-muted-foreground truncate max-w-[180px]">{acc.get(b.items[0]?.accountId)}{b.items.length > 1 ? ` +${b.items.length - 1}` : ""}</td>
                    <td className="px-3 py-2.5"><span className="flex items-center gap-1.5"><BillStatus b={b} />{b.attachments.length > 0 && <Paperclip className="w-3.5 h-3.5 text-muted-foreground" aria-label="Has receipt" />}</span></td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{inr(b.total)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{b.due ? inr(b.due) : <span className="text-muted-foreground">–</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="md:hidden space-y-2">
            {shown.map((b) => (
              <li key={b.id}><Link href={`/accounts/expenses/${b.id}`} className={`${card} p-3.5 flex gap-3`}>
                <div className="min-w-0 mr-auto"><p className="font-medium truncate">{b.vendorName}</p>
                  <p className="text-xs text-muted-foreground truncate">{fmtDate(b.date)} · {what(b) || acc.get(b.items[0]?.accountId)}</p>
                  <div className="mt-1.5 flex items-center gap-1.5"><BillStatus b={b} />{b.attachments.length > 0 && <Paperclip className="w-3.5 h-3.5 text-muted-foreground" />}</div></div>
                <div className="text-right"><p className="font-semibold tabular-nums">{inr(b.total)}</p>{b.due > 0 && <p className="text-xs text-muted-foreground">{inr(b.due)} due</p>}</div>
              </Link></li>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}
