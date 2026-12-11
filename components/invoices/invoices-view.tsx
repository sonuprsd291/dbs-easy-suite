"use client";

import { EmptyState } from "@/components/ui/stat-card";
import { rememberRecordOrder, useShortcutActions } from "@/components/shortcuts/shortcuts";
import Link from "next/link";
import { useEffect, useMemo, useState, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, ArrowUpDown, FilePlus2, FileText, Search, Trash2, X } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { formatINR } from "@/lib/gst";
import { StatusBadge, fmtDate, api, btnGhost, btnPrimary, field, useInvoiceRole, useConfirm, Toast, type ListItem } from "./shared";
import { SelectField } from "@/components/ui/select-field";
import { ChipRow, PhoneHeader, PhoneSearch } from "@/components/mobile/ui";
import { usePhone } from "@/components/mobile/use-phone";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { Plus } from "lucide-react";
import { docLabel, isDocType, type DocType } from "@/lib/invoice-types";

type Summary = { outstanding: number; overdue: number; billed: number; collected: number };
const INVOICE_FILTERS = ["all", "unpaid", "draft", "sent", "partial", "overdue", "paid", "cancelled", "archived"];
const LABEL: Record<string, string> = { all: "All (not archived)", unpaid: "Unpaid (owed to you)", partial: "Part paid", rejected: "Declined", archived: "Archived" };
const QUOTE_FILTERS = ["all", "draft", "sent", "accepted", "rejected", "expired", "archived"];
const RECEIPT_FILTERS = ["all", "draft", "received", "adjusted", "cancelled", "archived"];
Object.assign(LABEL, { received: "Not adjusted yet", adjusted: "Adjusted" });
const TAB: Record<DocType, string> = { invoice: "Invoices", quote: "Quotes", proforma: "Proforma", receipt: "Advances" };
const plural = (t: DocType) => (t === "receipt" ? "advance receipts" : `${docLabel(t).toLowerCase()}s`);

type SortKey = "number" | "customer" | "date" | "due" | "total" | "balance" | "status";
type Sort = { key: SortKey; dir: "asc" | "desc" };
const SORT_KEY = "inv.listSort";
const DEFAULT_SORT: Sort = { key: "number", dir: "desc" };
// Advance receipts: the part not yet set off against an invoice (nothing until the money is recorded)
const owedOf = (r: ListItem) => (r.status === "draft" || r.status === "cancelled" ? 0 : r.type === "receipt" ? (r.status === "paid" ? r.total - (r.adjusted ?? 0) : 0) : r.total - r.paid);
const text = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const COMPARE: Record<SortKey, (a: ListItem, b: ListItem) => number> = {
  // Natural order, so DBS/2026-27/0100 comes after DBS/2026-27/0099 and each series stays together
  number: (a, b) => text(a.number || "", b.number || ""),
  customer: (a, b) => text(a.customerName || "", b.customerName || ""),
  date: (a, b) => (a.issueDate || "").localeCompare(b.issueDate || ""),
  due: (a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""),
  total: (a, b) => a.total - b.total,
  balance: (a, b) => owedOf(a) - owedOf(b),
  status: (a, b) => text(a.displayStatus, b.displayStatus),
};
function sortRows(rows: ListItem[], s: Sort) {
  const m = s.dir === "asc" ? 1 : -1;
  // Ties fall back to the number, newest first, so the order never jumps around
  return [...rows].sort((a, b) => m * COMPARE[s.key](a, b) || -COMPARE.number(a, b) || (b.createdAt || "").localeCompare(a.createdAt || ""));
}
function Th({ k, label, sort, onSort, className = "" }: { k: SortKey; label: string; sort: Sort; onSort: (k: SortKey) => void; className?: string }) {
  const on = sort.key === k;
  const Icon = !on ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={`p-3 font-medium ${className}`} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onSort(k)} className={`inline-flex items-center gap-1 hover:text-foreground ${on ? "text-foreground" : ""} ${className.includes("text-right") ? "flex-row-reverse" : ""}`}>
        {label}<Icon className={`w-3.5 h-3.5 ${on ? "" : "opacity-40"}`} />
      </button>
    </th>
  );
}
function readSort(): Sort {
  try {
    const v = JSON.parse(localStorage.getItem(SORT_KEY) || "null");
    if (v && v.key in COMPARE && (v.dir === "asc" || v.dir === "desc")) return v;
  } catch {}
  return DEFAULT_SORT;
}

export function InvoicesView({ fixed }: { fixed?: "quote" } = {}) {
  const role = useInvoiceRole();
  const router = useRouter();
  const sp = useSearchParams();
  // Links from the dashboard open the list already filtered (?type=quote&status=sent)
  const phone = usePhone();
  // Phones have a Quotes tab of their own, so the Invoices tab shows invoices only
  const pickType = (): DocType => { const t = sp.get("type"); return fixed === "quote" ? "quote" : isDocType(t) ? t : "invoice"; };
  const [type, setType] = useState<DocType>(pickType);
  // Proforma and advance receipts show once Advance payments is switched on (or one is opened by link)
  const [advOn, setAdvOn] = useState(false);
  const tabs: DocType[] = role === "sales" ? (advOn ? ["quote", "proforma"] : ["quote"]) : advOn || type === "proforma" || type === "receipt" ? ["invoice", "quote", "proforma", "receipt"] : ["invoice", "quote"];
  const [status, setStatus] = useState(sp.get("status") || "all");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setType(pickType()); setStatus(sp.get("status") || "all"); }, [sp, fixed]);
  // Sales only work with quotes
  useEffect(() => { if (role === "sales") setType("quote"); }, [role]);
  const [q, setQ] = useState("");
  const [raw, setRows] = useState<ListItem[] | null>(null);
  // Rows load after mount, so the saved order is read before any header is drawn
  const [sort, setSort] = useState<Sort>(readSort);
  const rows = useMemo(() => (raw ? sortRows(raw, sort) : null), [raw, sort]);
  useEffect(() => { if (rows) rememberRecordOrder("/invoicing/invoices", rows.map((x) => x.id)); }, [rows]);
  function sortBy(key: SortKey) {
    // First click: numbers, dates and money start highest first; names and statuses A to Z
    const first: Sort["dir"] = key === "customer" || key === "status" ? "asc" : "desc";
    const next: Sort = sort.key === key ? { key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key, dir: first };
    setSort(next);
    try { localStorage.setItem(SORT_KEY, JSON.stringify(next)); } catch {}
  }
  const [sum, setSum] = useState<Summary | null>(null);
  const [err, setErr] = useState("");
  // Selecting several to archive or delete together
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { confirm, dialog } = useConfirm();
  const { user } = useCurrentUser();
  const canChange = !!role && role !== "viewer";
  useShortcutActions({ new: () => router.push(`/invoicing/invoices/new?type=${type}`) });

  const load = useCallback(async () => {
    const p = new URLSearchParams({ type });
    if (status !== "all") p.set("status", status);
    if (q.trim()) p.set("q", q.trim());
    const r = await api<{ invoices: ListItem[]; summary: Summary; advances?: boolean }>(`/api/invoices?${p}`);
    if (!r.ok) { setErr(r.data.error ?? "Could not load"); setRows([]); return; }
    setErr(""); setRows(r.data.invoices); setSum(r.data.summary); setAdvOn(!!r.data.advances);
    setSel((s) => new Set([...s].filter((id) => r.data.invoices.some((x) => x.id === id))));
  }, [type, status, q]);
  useEffect(() => { setSel(new Set()); }, [type, status]);

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = !!rows?.length && rows.every((r) => sel.has(r.id));
  async function bulk(action: "archive" | "unarchive" | "delete") {
    const ids = [...sel];
    if (action === "delete" && !(await confirm({
      title: `Delete ${ids.length} ${docLabel(type).toLowerCase()}${ids.length > 1 ? "s" : ""}?`,
      body: user?.role === "admin" ? "Drafts, quotes and cancelled invoices without payments are deleted for good. Anything else is skipped (cancel issued invoices first)." : "Only drafts can be deleted; anything else is skipped.",
      action: "Delete for good", danger: true,
    }))) return;
    setBusy(true);
    const r = await api<{ done: string[]; skipped: { number: string; reason: string }[] }>("/api/invoices/bulk", { method: "POST", body: JSON.stringify({ ids, action }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" }); return; }
    const verb = action === "archive" ? "Archived" : action === "unarchive" ? "Unarchived" : "Deleted";
    const skip = r.data.skipped;
    setMsg({ ok: skip.length === 0, text: `${verb} ${r.data.done.length}.${skip.length ? ` Skipped ${skip.length}: ${skip.slice(0, 3).map((s) => s.number).join(", ")}${skip.length > 3 ? "…" : ""} (${skip[0].reason})` : ""}` });
    setSel(new Set()); load();
  }
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const filters = type === "invoice" ? INVOICE_FILTERS : type === "receipt" ? RECEIPT_FILTERS : QUOTE_FILTERS;
  usePhoneAction(canChange ? { label: `New ${docLabel(type).toLowerCase()}`, icon: Plus, href: `/invoicing/invoices/new?type=${type}` } : null);

  if (phone) {
    const chips = type === "invoice"
      ? [["all", "All"], ["unpaid", "Unpaid"], ["overdue", "Overdue"], ["draft", "Draft"], ["partial", "Part paid"], ["paid", "Paid"], ["cancelled", "Cancelled"], ["archived", "Archived"]]
      : type === "receipt" ? RECEIPT_FILTERS.map((f) => [f, f === "all" ? "All" : LABEL[f] ?? f[0].toUpperCase() + f.slice(1)])
      : [["all", "All"], ["sent", "Waiting"], ["accepted", "Accepted"], ["draft", "Draft"], ["expired", "Expired"], ["rejected", "Declined"], ["archived", "Archived"]];
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const lateDays = (r: ListItem) => r.type === "invoice" && r.dueDate && r.total > r.paid && r.status !== "draft" && r.status !== "cancelled" ? Math.floor((today.getTime() - new Date(r.dueDate).setHours(0, 0, 0, 0)) / 864e5) : 0;
    return (
      <div className="page flex-1 overflow-y-auto pb-28">
        <PhoneHeader title={TAB[type]}>
          <PhoneSearch value={q} onChange={setQ} label="Search customer or number" placeholder="Search customer or number" />
          <ChipRow label="Status" value={status} onChange={setStatus} items={chips.map(([id, label]) => ({ id, label }))} />
        </PhoneHeader>
        <div className="space-y-3 px-4">
          {sum && type === "invoice" && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setStatus("unpaid")} className="m-press phone-card p-3 text-left"><span className="block text-xs text-muted-foreground">To collect</span><span className="block font-heading text-lg font-extrabold tabular-nums">{formatINR(sum.outstanding, { decimals: false })}</span></button>
              <button type="button" onClick={() => setStatus("overdue")} className="m-press phone-card p-3 text-left"><span className="block text-xs text-muted-foreground">Overdue</span><span className={`block font-heading text-lg font-extrabold tabular-nums ${sum.overdue ? "text-red-600 dark:text-red-400" : ""}`}>{formatINR(sum.overdue, { decimals: false })}</span></button>
            </div>
          )}
          {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
          {rows === null ? <div className="phone-card h-60 animate-pulse" /> : rows.length === 0 ? (
            <div className="phone-card">
              <EmptyState icon={FileText} title={q || status !== "all" ? "Nothing matches" : `No ${plural(type)} yet`}
                text={q || status !== "all" ? "Try another search or filter." : canChange ? `Tap New ${docLabel(type).toLowerCase()} to make one.` : "They'll show here."}>
                {(q || status !== "all") && <button type="button" className="text-sm font-semibold text-indigo-600" onClick={() => { setQ(""); setStatus("all"); }}>Show all</button>}
              </EmptyState>
            </div>
          ) : (
            <ul className="phone-card divide-y divide-border/60 overflow-hidden">
              {rows.map((r) => {
                const late = lateDays(r);
                const owed = r.status === "draft" || r.status === "cancelled" ? r.total : r.type === "invoice" ? r.total - r.paid : r.total;
                return (
                  <li key={r.id}>
                    <Link href={`/invoicing/invoices/${r.id}`} className="flex items-center gap-3 px-3.5 py-3 active:bg-muted">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-teal-100 text-sm font-bold text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">{(r.customerName || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("")}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold">{r.customerName}</span>
                        <span className="block truncate text-[13px] text-muted-foreground">
                          {r.number} · {late > 0 ? <span className="font-semibold text-red-600 dark:text-red-400">{late} day{late > 1 ? "s" : ""} late</span>
                            : r.dueDate && r.type === "invoice" && r.total > r.paid && r.status !== "draft" && r.status !== "cancelled" ? `due ${fmtDate(r.dueDate)}` : fmtDate(r.issueDate)}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-[15px] font-semibold tabular-nums">{formatINR(owed, { decimals: false })}</span>
                        <StatusBadge status={r.displayStatus} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {dialog}
        <Toast msg={msg} onClose={() => setMsg(null)} />
      </div>
    );
  }

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto w-full p-4 md:p-8 space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h1 className="text-2xl font-bold">Invoices</h1>
            <p className="text-sm text-muted-foreground">GST quotes and tax invoices for your customers.</p>
          </div>
          {role && role !== "viewer" && <Link href={`/invoicing/invoices/new?type=${type}`} className={btnPrimary}><FilePlus2 className="w-4 h-4" /> New {docLabel(type).toLowerCase()}</Link>}
        </div>

        {sum && type === "invoice" && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 max-sm:hidden">
            {[["Outstanding", sum.outstanding, ""], ["Overdue", sum.overdue, sum.overdue ? "text-red-500" : ""], ["Billed", sum.billed, ""], ["Collected", sum.collected, "text-green-600"]].map(([l, v, c]) => (
              <div key={l as string} className="rounded-xl border bg-card p-3">
                <p className="text-xs text-muted-foreground">{l as string}</p>
                <p className={`text-lg font-semibold tabular-nums ${c}`}>{formatINR(v as number, { decimals: false })}</p>
              </div>
            ))}
          </div>
        )}

        {/* Phones: invoices or quotes, search, and status chips */}
        <div className="sm:hidden space-y-3">
          {role !== "sales" && (
            <div role="tablist" className={`grid ${tabs.length > 2 ? "grid-cols-4" : "grid-cols-2"} gap-1 rounded-xl bg-muted p-1`}>
              {tabs.map((t) => (
                <button key={t} role="tab" aria-selected={type === t} onClick={() => { setType(t); setStatus("all"); }}
                  className={`h-9 rounded-lg text-sm font-semibold ${type === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>{TAB[t]}</button>
              ))}
            </div>
          )}
          <PhoneSearch value={q} onChange={setQ} label="Search customer or number" placeholder="Search customer or number" />
          <ChipRow label="Status" value={status} onChange={setStatus} items={filters.map((f) => ({ id: f, label: LABEL[f] ?? f[0].toUpperCase() + f.slice(1) }))} />
        </div>

        <div className="flex flex-wrap items-center gap-2 max-sm:hidden">
          <div role="tablist" className="inline-flex rounded-lg border p-0.5">
            {tabs.map((t) => (
              <button key={t} role="tab" aria-selected={type === t} onClick={() => { setType(t); setStatus("all"); }}
                className={`px-3 py-1 rounded-md text-sm ${type === t ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{TAB[t]}</button>
            ))}
          </div>
          <SelectField aria-label="Status" className={field + " !w-auto"} value={status} onChange={(e) => setStatus(e.target.value)}>
            {filters.map((f) => <option key={f} value={f}>{LABEL[f] ?? f[0].toUpperCase() + f.slice(1)}</option>)}
          </SelectField>
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground pointer-events-none" />
            <input aria-label="Search customer or number" className={field + " pl-8"} placeholder="Search customer or number" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>

        {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
        {canChange && sel.size > 0 && (
          <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2 pl-3 shadow-lg">
            <span className="text-sm font-medium mr-auto">{sel.size} selected</span>
            {status === "archived"
              ? <button className={btnGhost} disabled={busy} onClick={() => bulk("unarchive")}><ArchiveRestore className="w-4 h-4" /> Unarchive</button>
              : <button className={btnGhost} disabled={busy} onClick={() => bulk("archive")}><Archive className="w-4 h-4" /> Archive</button>}
            <button className={btnGhost + " text-red-600 dark:text-red-400"} disabled={busy} onClick={() => bulk("delete")}><Trash2 className="w-4 h-4" /> Delete</button>
            <button className="p-2 rounded-lg hover:bg-muted" aria-label="Clear selection" onClick={() => setSel(new Set())}><X className="w-4 h-4" /></button>
          </div>
        )}
        {rows === null ? <div className="skeleton h-40 rounded-xl" /> : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center space-y-2">
            <FileText className="w-8 h-8 mx-auto text-muted-foreground" />
            {q || status !== "all" ? (
              <>
                <p className="font-medium">Nothing matches</p>
                <button type="button" className="text-sm text-indigo-600 hover:underline" onClick={() => { setQ(""); setStatus("all"); }}>Clear search and filter</button>
              </>
            ) : (
              <>
                <p className="font-medium">No {plural(type)} yet</p>
                {role && role !== "viewer" && <Link href={`/invoicing/invoices/new?type=${type}`} className={btnPrimary + " mt-1"}><FilePlus2 className="w-4 h-4" /> Create your first {docLabel(type).toLowerCase()}</Link>}
              </>
            )}
          </div>
        ) : (
          <>
          <ul className="sm:hidden phone-card divide-y divide-border/60 overflow-hidden">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/invoicing/invoices/${r.id}`} className="flex items-center gap-3 px-3.5 py-3 active:bg-muted">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-teal-100 text-sm font-bold text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">{(r.customerName || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("")}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{r.customerName}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{r.number} · {fmtDate(r.issueDate)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[15px] font-semibold tabular-nums">{r.status === "partial" ? formatINR(r.total - r.paid) : formatINR(r.total)}</span>
                    <StatusBadge status={r.displayStatus} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block rounded-xl border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground border-b">
                {canChange && <th className="pl-3 w-8"><input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Select all" /></th>}
                <Th sort={sort} onSort={sortBy} k="number" label="Number" /><Th sort={sort} onSort={sortBy} k="customer" label="Customer" /><Th sort={sort} onSort={sortBy} k="date" label="Date" className="hidden sm:table-cell" />
                {type !== "receipt" && <Th sort={sort} onSort={sortBy} k="due" label={type === "invoice" ? "Due" : "Valid until"} className="hidden md:table-cell" />}<Th sort={sort} onSort={sortBy} k="total" label="Total" className="text-right" />
                {(type === "invoice" || type === "receipt") && <Th sort={sort} onSort={sortBy} k="balance" label={type === "receipt" ? "Not adjusted" : "Balance"} className="text-right hidden sm:table-cell" />}<Th sort={sort} onSort={sortBy} k="status" label="Status" />
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => router.push(`/invoicing/invoices/${r.id}`)} className={`border-b last:border-0 hover:bg-muted/50 cursor-pointer ${sel.has(r.id) ? "bg-indigo-50/60 dark:bg-indigo-950/30" : ""}`}>
                    {canChange && <td className="pl-3" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.number}`} /></td>}
                    <td className="p-3"><Link href={`/invoicing/invoices/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-indigo-600 hover:underline whitespace-nowrap">{r.number}</Link></td>
                    <td className="p-3 max-w-[220px] truncate">{r.customerName}</td>
                    <td className="p-3 hidden sm:table-cell whitespace-nowrap">{fmtDate(r.issueDate)}</td>
                    {type !== "receipt" && <td className="p-3 hidden md:table-cell whitespace-nowrap">{fmtDate(r.dueDate)}</td>}
                    <td className="p-3 text-right tabular-nums whitespace-nowrap">{formatINR(r.total)}</td>
                    {(type === "invoice" || type === "receipt") && <td className="p-3 text-right tabular-nums hidden sm:table-cell whitespace-nowrap">{r.status === "draft" || r.status === "cancelled" ? "–" : formatINR(owedOf(r))}</td>}
                    <td className="p-3"><StatusBadge status={r.displayStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}
