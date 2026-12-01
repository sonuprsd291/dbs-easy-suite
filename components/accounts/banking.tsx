"use client";

import { useShortcutActions } from "@/components/shortcuts/shortcuts";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowUpDown, Check, CreditCard, EyeOff, Landmark, Link2, Plus, Undo2, Upload, Wallet, X } from "lucide-react";
import { AccountSelect, Amt, Loading, Page, PageHead, Portal, Toast, accLabel, api, btnGhost, btnPrimary, card, defaultMoneyAccount, field, fmtDate, inr, isMoney, paiseIn, today, useAcMeta, type Msg } from "./shared";

/** Icon, tone and the small line under the name for a bank, cash or card account. */
const kindOf = (a: { sub: string; accountNo: string | null; ifsc: string | null }) =>
  a.sub === "cash" ? { icon: <Wallet className="w-4 h-4" />, tone: "tone-green", line: "Cash", empty: "Cash in hand" }
  : a.sub === "credit_card" ? { icon: <CreditCard className="w-4 h-4" />, tone: "tone-amber", line: a.accountNo ? `Card ••${a.accountNo.slice(-4)}` : "Credit card", empty: "No statement imported yet" }
  : { icon: <Landmark className="w-4 h-4" />, tone: "tone-blue", line: [a.accountNo && `A/c ••${a.accountNo.slice(-4)}`, a.ifsc].filter(Boolean).join(" · ") || "Bank account", empty: "No statement imported yet" };

type Recon = { new: number; matched: number; ignored: number; lastDate: string | null; unreconciledEntries: number };
type BankAcc = { id: string; name: string; sub: string; bankName: string | null; accountNo: string | null; ifsc: string | null; balance: number; recon: Recon };

export function BankingPage() {
  const { meta } = useAcMeta();
  const [list, setList] = useState<BankAcc[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sp = useSearchParams();
  const canWrite = meta?.role === "accountant";
  const [moving, setMoving] = useState(sp.get("transfer") === "1");
  useShortcutActions({ new: () => { if (canWrite) setMoving(true); } });
  const [msg, setMsg] = useState<Msg>(null);
  const load = () => api<{ accounts: BankAcc[] }>("/api/accounts/bank").then((r) => {
    if (r.ok) { setList(r.data.accounts); setErr(null); } else setErr(r.data.error ?? "Couldn't load your accounts");
  }).catch(() => setErr("Couldn't reach the server"));
  useEffect(() => { load(); }, []);
  return (
    <Page>
      <PageHead title="Banking" sub="Bank and cash balances. Import a statement to check every line against the books.">
        {canWrite && <>
          <button className={btnGhost} onClick={() => setMoving((m) => !m)}><ArrowLeftRight className="w-4 h-4" /> Transfer</button>
          <Link href="/accounts/chart?new=bank" className={btnPrimary}><Plus className="w-4 h-4" /> Bank account</Link>
        </>}
      </PageHead>
      {moving && meta && canWrite && <Transfer accounts={meta.accounts.filter(isMoney)} onDone={() => { setMoving(false); load(); setMsg({ ok: true, text: "Transfer recorded" }); }} onCancel={() => setMoving(false)} setMsg={setMsg} />}
      {list === null ? <Loading error={err} retry={load} h="h-48" /> : !list.length ? (
        <div className={`${card} p-5 text-sm text-muted-foreground`}>No bank or cash accounts yet.{canWrite && <> <Link className="text-indigo-600 hover:underline" href="/accounts/chart?new=bank">Add your bank account</Link>.</>}</div>
      ) : (
        <>
          {/* Cards are liabilities: what's spent on them isn't money in hand */}
          <p className="text-sm text-muted-foreground">Bank and cash <span className="font-semibold text-foreground tabular-nums">{inr(list.filter((a) => a.sub !== "credit_card").reduce((s, a) => s + a.balance, 0))}</span></p>
          <ul className="grid sm:grid-cols-2 gap-3">
            {list.map((a) => { const k = kindOf(a); return (
              <li key={a.id}><Link href={`/accounts/banking/${a.id}`} className={`${card} p-4 flex flex-col gap-3 h-full hover:border-indigo-400`}>
                <div className="flex items-center gap-3">
                  <span className={`tile-icon ${k.tone}`}>{k.icon}</span>
                  <span className="min-w-0 mr-auto"><span className="block font-semibold truncate">{a.name}</span>
                    <span className="block text-xs text-muted-foreground truncate">{k.line}</span></span>
                  {meta?.settings.depositAccountId === a.id && <span className="text-[11px] rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 shrink-0">Default</span>}
                </div>
                <p className="text-2xl font-bold tabular-nums"><Amt v={a.balance} dash={false} /></p>
                <p className="text-xs text-muted-foreground">{a.recon.lastDate ? <>Statement to {fmtDate(a.recon.lastDate)} · {a.recon.new ? <span className="text-amber-700 dark:text-amber-400 font-medium">{a.recon.new} to match</span> : "all matched"}</> : k.empty}</p>
              </Link></li>
            ); })}
          </ul>
        </>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function Transfer({ accounts, onDone, onCancel, setMsg }: { accounts: { id: string; archived: boolean }[]; onDone: () => void; onCancel: () => void; setMsg: (m: Msg) => void }) {
  const { meta } = useAcMeta();
  const live = accounts.filter((a) => !a.archived);
  const [from, setFrom] = useState(defaultMoneyAccount(meta));
  const [to, setTo] = useState(() => live.find((a) => a.id !== defaultMoneyAccount(meta))?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amt = paiseIn(amount);
    if (!from || !to) { setMsg({ ok: false, text: "Choose both accounts" }); return; }
    if (from === to) { setMsg({ ok: false, text: "From and To must be different accounts" }); return; }
    if (!amt) { setMsg({ ok: false, text: "Enter the amount as a number, e.g. 5000" }); return; }
    setBusy(true);
    try {
      const r = await api("/api/accounts/bank/transfer", { method: "POST", body: JSON.stringify({ fromId: from, toId: to, amount: amt, date, narration: note || null }) });
      if (r.ok) onDone(); else setMsg({ ok: false, text: r.data.error ?? "Couldn't record it" });
    } catch { setMsg({ ok: false, text: "Couldn't reach the server" }); } finally { setBusy(false); }
  }
  const L = (l: string, el: React.ReactNode) => <label className="block space-y-1"><span className="text-xs font-medium text-muted-foreground">{l}</span>{el}</label>;
  return (
    <form onSubmit={save} className={`${card} p-4 md:p-5 grid sm:grid-cols-3 gap-3 items-end`}>
      {L("From", <AccountSelect accounts={meta?.accounts ?? []} value={from} onChange={setFrom} filter={isMoney} ariaLabel="From" />)}
      <div className="flex items-end gap-2">
        <button type="button" className="p-2.5 rounded-lg border hover:bg-muted shrink-0" title="Swap" aria-label="Swap From and To" onClick={() => { setFrom(to); setTo(from); }}><ArrowUpDown className="w-4 h-4" /></button>
        <div className="flex-1 min-w-0">{L("To", <AccountSelect accounts={meta?.accounts ?? []} value={to} onChange={setTo} filter={(a) => isMoney(a) && a.id !== from} ariaLabel="To" />)}</div>
      </div>
      {L("Amount (₹)", <input className={field} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />)}
      {L("Date", <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />)}
      {L("Note", <input className={field} value={note} maxLength={300} placeholder="e.g. Cash withdrawn" onChange={(e) => setNote(e.target.value)} />)}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : "Record transfer"}</button><button type="button" className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

type Line = { id: string; accountId: string; date: string; description: string; reference: string | null; amount: number; status: "new" | "matched" | "ignored"; journalId: string | null; journalNarration: string | null; journalDate: string | null };

export function BankAccountPage({ id }: { id: string }) {
  const { meta } = useAcMeta();
  const [d, setD] = useState<{ account: BankAcc; balance: number; recon: Recon; lines: Line[]; tab: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"new" | "matched" | "ignored">("new");
  const [open, setOpen] = useState<Line | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Each response says which tab it was for, so a slow earlier request can't show the wrong list
  const load = (t = tab) => api<{ account: BankAcc; balance: number; recon: Recon; lines: Line[] }>(`/api/accounts/bank/${id}?status=${t}`).then((r) => {
    if (r.ok) { setD((cur) => (t === tabRef.current || !cur ? { ...r.data, tab: t } : cur)); setErr(null); } else setErr(r.data.error ?? "Not found");
  }).catch(() => setErr("Couldn't reach the server"));
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  useEffect(() => { load(); }, [id, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const canWrite = meta?.role === "accountant";

  async function upload(f: File | undefined) {
    if (!f || !d) return;
    if (f.size > 5 * 1024 * 1024) { setMsg({ ok: false, text: "The file is too big (5 MB at most)" }); return; }
    setBusy(true);
    try {
      const fd = new FormData(); fd.append("file", f);
      const r = await fetch(`/api/accounts/bank/${id}/import`, { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ ok: false, text: j.error ?? "Couldn't read the file" }); return; }
      setMsg({ ok: true, text: `${d.account.name}: ${j.added} new line${j.added === 1 ? "" : "s"} (${fmtDate(j.from)} to ${fmtDate(j.to)})${j.matched ? `, ${j.matched} matched automatically` : ""}${j.skipped ? `. ${j.skipped} already imported` : ""}.` });
      if (tab === "new") load("new"); else setTab("new");
    } catch { setMsg({ ok: false, text: "Couldn't reach the server" }); } finally { setBusy(false); }
  }
  const [acting, setActing] = useState<string | null>(null);
  async function quick(l: Line, action: "ignore" | "unignore" | "unmatch") {
    if (acting) return;
    setActing(l.id);
    try {
      const r = await api(`/api/accounts/bank/lines/${l.id}`, { method: "POST", body: JSON.stringify({ action }) });
      if (r.ok) await load(); else setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" });
    } catch { setMsg({ ok: false, text: "Couldn't reach the server" }); } finally { setActing(null); }
  }

  if (!d) return <Page><Link href="/accounts/banking" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Banking</Link><Loading error={err} retry={() => load()} /><Toast msg={msg} onClose={() => setMsg(null)} /></Page>;
  const a = d.account;
  return (
    <Page>
      <Link href="/accounts/banking" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Banking</Link>
      <PageHead title={a.name} sub={<>Balance in the books <span className="font-semibold text-foreground tabular-nums">{inr(d.balance)}</span>{d.recon.lastDate ? ` · statement imported to ${fmtDate(d.recon.lastDate)}` : ""}</>}>
        <Link href={`/accounts/ledger/${a.id}`} className={btnGhost}>Ledger</Link>
        {canWrite && <>
          <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          <button className={btnPrimary} disabled={busy} title={`Import a statement of ${accLabel({ name: a.name, last4: a.accountNo?.slice(-4) })}`} onClick={() => fileRef.current?.click()}><Upload className="w-4 h-4" /> {busy ? "Reading…" : "Import statement"}</button>
        </>}
      </PageHead>
      {!d.recon.lastDate && <p className={`${card} p-4 text-sm text-muted-foreground`}>Download the statement of <b className="text-foreground">{accLabel({ name: a.name, last4: a.accountNo?.slice(-4) })}</b> from net banking from net banking as <b>CSV</b> (or open the Excel file and save it as CSV), then import it here. Every line is listed so you can match it to an entry in the books, add a missing expense, or mark an invoice as paid. Importing the same file twice is safe: lines already in are skipped.</p>}
      <div role="tablist" aria-label="Statement lines" className="inline-flex rounded-lg border p-0.5">
        {([["new", `To match (${d.recon.new})`], ["matched", `Matched (${d.recon.matched})`], ["ignored", `Ignored (${d.recon.ignored})`]] as const).map(([k, l]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-controls="bank-lines" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-md text-sm ${tab === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
        ))}
      </div>
      <div id="bank-lines" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {!d.lines.length ? <p className="text-sm text-muted-foreground">{tab === "new" ? (d.recon.lastDate ? "Everything on the statement is matched." : "Nothing imported yet.") : "None."}</p> : (
        <ul className={`${card} divide-y`}>
          {d.lines.map((l) => (
            <li key={l.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="w-24 shrink-0 text-sm text-muted-foreground">{fmtDate(l.date)}</span>
              <span className="min-w-0 flex-1 basis-48"><span className="block text-sm truncate">{l.description}</span>
                {l.status === "matched" ? <span className="block text-xs text-green-700 dark:text-green-400 truncate"><Check className="w-3 h-3 inline -mt-0.5" /> {l.journalId ? <Link className="hover:underline" href={`/accounts/journals/${l.journalId}`}>{l.journalNarration}</Link> : "Matched"}</span>
                  : l.reference && <span className="block text-xs text-muted-foreground truncate">{l.reference}</span>}</span>
              <span className={`w-28 text-right font-semibold tabular-nums ${l.amount > 0 ? "text-green-700 dark:text-green-400" : ""}`}>{l.amount > 0 ? "+" : l.amount < 0 ? "−" : ""}{inr(Math.abs(l.amount))}</span>
              {canWrite && <span className="flex gap-1 ml-auto sm:ml-0">
                {l.status === "new" && <><button className={btnPrimary + " !py-1.5 text-xs"} onClick={() => setOpen(l)}><Link2 className="w-3.5 h-3.5" /> Match</button>
                  <button className="p-2 rounded-lg hover:bg-muted text-muted-foreground" title="Ignore" aria-label="Ignore line" disabled={acting === l.id} onClick={() => quick(l, "ignore")}><EyeOff className="w-4 h-4" /></button></>}
                {l.status === "matched" && <button className={btnGhost + " !py-1.5 text-xs"} disabled={acting === l.id} onClick={() => quick(l, "unmatch")}><Undo2 className="w-3.5 h-3.5" /> Undo</button>}
                {l.status === "ignored" && <button className={btnGhost + " !py-1.5 text-xs"} disabled={acting === l.id} onClick={() => quick(l, "unignore")}><Undo2 className="w-3.5 h-3.5" /> Restore</button>}
              </span>}
            </li>
          ))}
        </ul>
      )}
      </div>
      {open && <MatchDrawer line={open} onClose={() => setOpen(null)} onDone={(t) => { setOpen(null); setMsg({ ok: true, text: t }); load(); }} setMsg={setMsg} />}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

type Cand = { journalId: string; date: string; narration: string | null; number: string | null; kind: string };
function MatchDrawer({ line, onClose, onDone, setMsg }: { line: Line; onClose: () => void; onDone: (t: string) => void; setMsg: (m: Msg) => void }) {
  const { meta } = useAcMeta();
  const [d, setD] = useState<{ candidates: Cand[]; invoices: { id: string; number: string; customerName: string; due: number }[]; bills: { id: string; number: string; vendorName: string; due: number; tds: number }[] } | null>(null);
  const [acc, setAcc] = useState("");
  const [note, setNote] = useState(line.description);
  const [tds, setTds] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef(onClose);
  const loadD = () => api<NonNullable<typeof d>>(`/api/accounts/bank/lines/${line.id}`).then((r) => { if (r.ok) { setD(r.data); setErr(null); } else setErr(r.data.error ?? "Couldn't load"); }).catch(() => setErr("Couldn't reach the server"));
  useEffect(() => { loadD(); }, [line.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Escape closes; focus starts on Close (autoFocus) and goes back to where it was when the panel shuts
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); back?.focus?.(); };
  }, []);
  const inflow = line.amount > 0;
  const t = paiseIn(tds);
  async function act(body: Record<string, unknown>, done: string) {
    if (busy) return;
    if (t === null) { setMsg({ ok: false, text: "Enter the TDS as a number, e.g. 1000" }); return; }
    setBusy(true);
    try {
      const r = await api(`/api/accounts/bank/lines/${line.id}`, { method: "POST", body: JSON.stringify(body) });
      if (r.ok) onDone(done); else setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" });
    } catch { setMsg({ ok: false, text: "Couldn't reach the server" }); } finally { setBusy(false); }
  }
  return (
    <Portal>
      <div className="fixed inset-0 z-[60] flex justify-end" onClick={onClose}>
        <div className="absolute inset-0 bg-black/40" />
        <div role="dialog" aria-modal="true" aria-label="Match statement line" onClick={(e) => e.stopPropagation()} className="relative w-full max-w-md h-full overflow-y-auto bg-background border-l shadow-2xl p-5 space-y-5">
          <div className="flex items-start gap-2">
            <div className="mr-auto"><p className="text-xs text-muted-foreground">{fmtDate(line.date)} · {inflow ? "Money in" : "Money out"}</p>
              <p className={`text-2xl font-bold tabular-nums ${inflow ? "text-green-700 dark:text-green-400" : ""}`}>{inr(Math.abs(line.amount))}</p>
              <p className="text-sm text-muted-foreground break-words">{line.description}</p></div>
            <button autoFocus aria-label="Close" className="p-1.5 rounded-lg hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
          {!d ? <Loading error={err} retry={loadD} h="h-40" /> : (
            <fieldset disabled={busy} className="space-y-5">
              {d.candidates.length > 0 && (
                <section className="space-y-2"><h3 className="text-sm font-semibold">Already in the books</h3>
                  <ul className="space-y-1.5">{d.candidates.map((c) => (
                    <li key={c.journalId}><button className="w-full text-left rounded-xl border p-3 hover:border-indigo-400" onClick={() => act({ action: "match", journalId: c.journalId }, "Matched")}>
                      <span className="block text-sm font-medium">{c.narration ?? c.number}</span><span className="block text-xs text-muted-foreground">{fmtDate(c.date)}{c.number ? ` · ${c.number}` : ""}</span></button></li>
                  ))}</ul></section>
              )}
              {inflow && d.invoices.length > 0 && (
                <section className="space-y-2"><h3 className="text-sm font-semibold">Payment for an invoice</h3>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">TDS the customer held back (₹)<input className={field + " !w-24"} inputMode="decimal" value={tds} onChange={(e) => setTds(e.target.value)} /></label>
                  <ul className="space-y-1.5 max-h-64 overflow-y-auto">{d.invoices.map((i) => (
                    <li key={i.id}><button className="w-full text-left rounded-xl border p-3 hover:border-indigo-400 flex gap-2" onClick={() => act({ action: "invoice", invoiceId: i.id, tds: t }, `Recorded on ${i.number}`)}>
                      <span className="mr-auto min-w-0"><span className="block text-sm font-medium truncate">{i.customerName}</span><span className="block text-xs text-muted-foreground">{i.number}</span></span>
                      <span className={`text-sm tabular-nums ${i.due === line.amount + (t ?? 0) ? "font-semibold text-green-700 dark:text-green-400" : ""}`}>{inr(i.due)} due</span></button></li>
                  ))}</ul></section>
              )}
              {!inflow && d.bills.length > 0 && (
                <section className="space-y-2"><h3 className="text-sm font-semibold">Payment of a bill</h3>
                  <ul className="space-y-1.5 max-h-64 overflow-y-auto">{d.bills.map((b) => (
                    <li key={b.id}><button className="w-full text-left rounded-xl border p-3 hover:border-indigo-400 flex gap-2" onClick={() => act({ action: "bill", billId: b.id, tds: -line.amount + b.tds === b.due ? b.tds : 0 }, `Paid ${b.number}`)}>
                      <span className="mr-auto min-w-0"><span className="block text-sm font-medium truncate">{b.vendorName}</span><span className="block text-xs text-muted-foreground">{b.number}</span></span>
                      <span className="text-sm tabular-nums">{inr(b.due)} due</span></button></li>
                  ))}</ul></section>
              )}
              <section className="space-y-2"><h3 className="text-sm font-semibold">Add it to the books</h3>
                <AccountSelect accounts={meta?.accounts ?? []} value={acc} onChange={setAcc} ariaLabel="What it was for"
                  filter={(a) => a.id !== line.accountId && a.sysKey !== "ar" && a.sysKey !== "ap"} placeholder={inflow ? "What was this money?" : "What was this spent on?"} />
                <input className={field} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} aria-label="Description" />
                <button className={btnPrimary} disabled={!acc} onClick={() => act({ action: "create", accountId: acc, narration: note }, "Added to the books")}>Add entry</button>
                <p className="text-xs text-muted-foreground">For bank charges, interest, owner money in or out, and the like. For money moved between your own accounts, pick the other account (check &ldquo;Already in the books&rdquo; first, so it isn&apos;t added twice).</p>
              </section>
            </fieldset>
          )}
        </div>
      </div>
    </Portal>
  );
}
