"use client";

import { useShortcutActions } from "@/components/shortcuts/shortcuts";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Lock, Plus, X } from "lucide-react";
import {
  Amt, CsvButton, KIND_LABEL, Loading, Page, PageHead, PeriodPicker, Toast, api, btnGhost, btnPrimary, card, csvMoney, downloadCsv, field, fmtDate, fyOf, inr, paiseIn, sourceHref,
  toRupees, today, useAcMeta, useConfirm, type AcType, type Msg,
} from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Acc = {
  id: string; code: string; name: string; type: AcType; sub: string; sysKey: string | null; description: string | null; bankName: string | null; accountNo: string | null;
  ifsc: string | null; openingBalance: number; archived: boolean; balance: number;
};
const debitNature = (t: AcType) => t === "asset" || t === "expense";

export function ChartPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta, refresh } = useAcMeta();
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<Acc[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<Acc> | null>(sp.get("new") === "bank" ? { type: "asset", sub: "bank" } : sp.get("new") === "account" ? { type: "expense", sub: "expense" } : null);
  useEffect(() => { const n = sp.get("new"); if (n === "bank") setEdit({ type: "asset", sub: "bank" }); else if (n === "account") setEdit({ type: "expense", sub: "expense" }); }, [sp]);
  const canWrite = meta?.role === "accountant";
  useShortcutActions({ new: () => { if (canWrite) setEdit({ type: "expense", sub: "expense" }); } });
  const [archived, setArchived] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const load = () => api<{ accounts: Acc[] }>("/api/accounts/chart").then((r) => { if (r.ok) { setRows(r.data.accounts); setErr(null); } else setErr(r.data.error ?? "Couldn't load the chart"); })
    .catch(() => setErr("Couldn't reach the server"));
  useEffect(() => { load(); }, []);
  /** Close the form; a ?new= link is cleared so a reload doesn't open it again. */
  const close = () => { setEdit(null); if (sp.get("new")) router.replace("/accounts/chart"); };

  async function toggleArchive(a: Acc) {
    const r = await api(`/api/accounts/chart/${a.id}`, { method: "PATCH", body: JSON.stringify({ archived: !a.archived }) });
    if (r.ok) { load(); refresh(); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't change it" });
  }
  async function remove(a: Acc) {
    if (!(await confirm({ title: `Delete “${a.name}”?`, action: "Delete", danger: true }))) return;
    const r = await api(`/api/accounts/chart/${a.id}`, { method: "DELETE" });
    if (r.ok) { close(); load(); refresh(); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }
  function csv() {
    downloadCsv("chart-of-accounts.csv", [["Code", "Account", "Type", "Group", "Balance"], ...(rows ?? []).map((a) => [a.code, a.name, a.type, meta?.types.find((t) => t.id === a.type)?.subs.find((s) => s.id === a.sub)?.label, csvMoney(debitNature(a.type) ? a.balance : -a.balance)])]);
  }

  return (
    <Page>
      <PageHead title="Chart of accounts" sub="Every account in the books with today's balance. Click one for its ledger.">
        <CsvButton onClick={csv} />
        {canWrite && <button className={btnPrimary} onClick={() => (edit ? close() : setEdit({ type: "expense", sub: "expense" }))}>{edit ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {edit ? "Close" : "New account"}</button>}
      </PageHead>
      {/* Keyed by account: switching from one account's form to another's starts fresh */}
      {edit && meta && canWrite && <AccountForm key={edit.id ?? `new-${edit.sub}`} initial={edit} onDone={(t) => { close(); load(); refresh(); setMsg({ ok: true, text: t }); }} onCancel={close} onDelete={edit.id ? () => remove(edit as Acc) : undefined} setMsg={setMsg} />}
      <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived</label>
      {!rows || !meta ? <Loading error={err} retry={load} h="h-96" /> : meta.types.map((t) => {
        const list = rows.filter((a) => a.type === t.id && (archived || !a.archived));
        if (!list.length) return null;
        const total = list.reduce((s, a) => s + (debitNature(a.type) ? a.balance : -a.balance), 0);
        return (
          <section key={t.id} className={`${card} overflow-hidden`}>
            <div className="flex items-center px-4 py-3 bg-muted/40"><h2 className="font-semibold mr-auto">{t.label}</h2><span className="text-sm font-semibold tabular-nums">{inr(total)}</span></div>
            {t.subs.map((s) => {
              const xs = list.filter((a) => a.sub === s.id);
              if (!xs.length) return null;
              return (
                <div key={s.id}>
                  <h3 className="px-4 pt-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{s.label}</h3>
                  <ul className="divide-y">
                    {xs.map((a) => (
                      <li key={a.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                        <span className="w-10 sm:w-12 shrink-0 text-xs text-muted-foreground tabular-nums">{a.code}</span>
                        <Link href={`/accounts/ledger/${a.id}`} className={`min-w-0 mr-auto break-words sm:truncate hover:underline ${a.archived ? "text-muted-foreground line-through" : ""}`}>{a.name}</Link>
                        {a.sysKey && <Lock className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-label="Used by the books" />}
                        <Amt v={debitNature(a.type) ? a.balance : -a.balance} className="w-24 sm:w-28 shrink-0 text-right" />
                        {canWrite && <button className="shrink-0 -my-1.5 -mx-1 px-2 py-2 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-muted" onClick={() => setEdit(a)} aria-label={`Edit ${a.name}`}>Edit</button>}
                        {canWrite && !a.sysKey && <button className="shrink-0 text-xs text-muted-foreground hover:text-foreground px-1 py-2" onClick={() => toggleArchive(a)}>{a.archived ? "Restore" : "Archive"}</button>}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        );
      })}
      <p className="text-xs text-muted-foreground flex items-center gap-1"><Lock className="w-3 h-3" /> Accounts the books use themselves (cash, bank, receivables, GST, TDS…) can be renamed but not removed.</p>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function AccountForm({ initial, onDone, onCancel, onDelete, setMsg }: { initial: Partial<Acc>; onDone: (t: string) => void; onCancel: () => void; onDelete?: () => void; setMsg: (m: Msg) => void }) {
  const { meta } = useAcMeta();
  const nat = debitNature((initial.type ?? "expense") as AcType);
  const [f, setF] = useState({
    name: initial.name ?? "", code: initial.code ?? "", type: (initial.type ?? "expense") as AcType, sub: initial.sub ?? "expense", description: initial.description ?? "",
    bankName: initial.bankName ?? "", accountNo: initial.accountNo ?? "", ifsc: initial.ifsc ?? "",
    opening: toRupees(Math.abs(initial.openingBalance ?? 0)), openingSide: !initial.openingBalance ? "normal" : initial.openingBalance < 0 ? (nat ? "cr" : "normal") : (nat ? "normal" : "dr"),
  });
  const sys = !!initial.sysKey;
  const t = meta?.types.find((x) => x.id === f.type);
  const isBank = f.sub === "bank", isCard = f.sub === "credit_card";
  const normalDebit = debitNature(f.type);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const amt = paiseIn(f.opening);
    if (amt === null) { setMsg({ ok: false, text: "Enter the opening balance as a number without a minus sign, and pick the side below" }); return; }
    // Stored as debit-positive; "normal" means the usual side for this kind of account
    const debitSide = f.openingSide === "normal" ? normalDebit : f.openingSide === "dr";
    const body = { name: f.name, code: f.code || undefined, type: f.type, sub: f.sub, description: f.description || null, bankName: f.bankName || null, accountNo: f.accountNo || null, ifsc: f.ifsc || null, openingBalance: debitSide ? amt : -amt };
    setBusy(true);
    try {
      const r = await api(initial.id ? `/api/accounts/chart/${initial.id}` : "/api/accounts/chart", { method: initial.id ? "PATCH" : "POST", body: JSON.stringify(body) });
      if (r.ok) onDone(initial.id ? "Saved" : "Account added"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't save" });
    } catch { setMsg({ ok: false, text: "Couldn't reach the server" }); } finally { setBusy(false); }
  }
  const L = (l: string, el: React.ReactNode, cls = "") => <label className={`block space-y-1 ${cls}`}><span className="text-xs font-medium text-muted-foreground">{l}</span>{el}</label>;
  return (
    <form onSubmit={save} className={`${card} p-4 md:p-5 space-y-3`}>
      <h2 className="font-semibold">{initial.id ? `Edit ${initial.name}` : "New account"}</h2>
      <div className="grid sm:grid-cols-[1fr_100px] gap-3">
        {L("Name", <input className={field} required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={isBank ? "e.g. Aqua Bank current account" : isCard ? "e.g. Company credit card" : "e.g. Courier charges"} />)}
        {L("Code", <input className={field} maxLength={12} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="Auto" />)}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        {L("Type", <SelectField className={field} disabled={sys} value={f.type} onChange={(e) => { const nt = e.target.value as AcType; setF({ ...f, type: nt, sub: meta?.types.find((x) => x.id === nt)?.subs[0].id ?? "" }); }}>
          {meta?.types.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</SelectField>)}
        {L("Group", <SelectField className={field} disabled={sys} value={f.sub} onChange={(e) => setF({ ...f, sub: e.target.value })}>{t?.subs.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</SelectField>)}
      </div>
      {isBank && <div className="grid sm:grid-cols-3 gap-3">
        {L("Bank", <input className={field} maxLength={80} value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} />)}
        {L("Account number", <input className={field} maxLength={40} inputMode="numeric" value={f.accountNo} onChange={(e) => setF({ ...f, accountNo: e.target.value })} />)}
        {L("IFSC", <input className={field + " uppercase"} maxLength={20} value={f.ifsc} onChange={(e) => setF({ ...f, ifsc: e.target.value.toUpperCase() })} />)}
      </div>}
      {isCard && <div className="grid sm:grid-cols-2 gap-3">
        {L("Card issuer", <input className={field} maxLength={80} value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} />)}
        {L("Last 4 digits", <input className={field} maxLength={4} inputMode="numeric" value={f.accountNo} onChange={(e) => setF({ ...f, accountNo: e.target.value.replace(/\D/g, "") })} />)}
      </div>}
      {(f.type === "asset" || f.type === "liability" || f.type === "equity") && (
        <div className="grid sm:grid-cols-[1fr_1fr] gap-3">
          {L(`Opening balance on ${fmtDate(meta?.settings.startDate)} (₹)`, <input className={field} inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} placeholder="0" />)}
          {L("Which side", <SelectField className={field} value={f.openingSide} onChange={(e) => setF({ ...f, openingSide: e.target.value })}>
            <option value="normal">{f.type === "asset" ? "Have (normal)" : "Owe (normal)"}</option><option value={normalDebit ? "cr" : "dr"}>{f.type === "asset" ? "Overdrawn / negative" : "Negative"}</option></SelectField>)}
        </div>
      )}
      {L("Description", <input className={field} maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Optional" />)}
      <div className="flex flex-wrap gap-2"><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : initial.id ? "Save" : "Add account"}</button><button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
        {onDelete && !sys && <button type="button" className={btnGhost + " text-red-600 ml-auto"} onClick={onDelete}>Delete</button>}</div>
    </form>
  );
}

type LedgerData = {
  account: Acc; from: string; to: string; party: string | null; opening: number; closing: number; sign: number; debit: number; credit: number; parties: string[]; total?: number; truncated?: boolean;
  rows: { id: string; journalId: string; date: string; kind: string; number: string | null; narration: string | null; refType: string | null; refId: string | null; debit: number; credit: number; balance: number; partyName: string | null; memo: string | null; against: string | null }[];
};

export function LedgerPage({ id }: { id: string }) {
  const [fy] = useState(() => fyOf(today()));
  const [from, setFrom] = useState(fy[0]);
  const [to, setTo] = useState(fy[1]);
  const [party, setParty] = useState("");
  const [d, setD] = useState<LedgerData | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const u = new URLSearchParams({ accountId: id, from, to });
    if (party) u.set("party", party);
    let live = true; // a newer period replaces an older request still on its way
    api<LedgerData>(`/api/accounts/ledger?${u}`).then((r) => { if (!live) return; if (r.ok) { setD(r.data); setErr(""); } else setErr(r.data.error ?? "Couldn't load"); })
      .catch(() => live && setErr("Couldn't reach the server"));
    return () => { live = false; };
  }, [id, from, to, party, tick]);
  const show = (v: number) => (d ? v * d.sign : v);
  function csv() {
    if (!d) return;
    downloadCsv(`ledger-${d.account.name.replace(/\W+/g, "-")}.csv`, [["Date", "Entry", "Number", "Party", "Against", "Debit", "Credit", "Balance"],
      ["", "Opening balance", "", "", "", "", "", csvMoney(show(d.opening))],
      ...d.rows.map((r) => [r.date, r.narration ?? KIND_LABEL[r.kind], r.number, r.partyName, r.against, r.debit ? csvMoney(r.debit) : "", r.credit ? csvMoney(r.credit) : "", csvMoney(show(r.balance))]),
      ["", "Closing balance", "", "", "", csvMoney(d.debit), csvMoney(d.credit), csvMoney(show(d.closing))]]);
  }
  return (
    <Page wide>
      <Link href="/accounts/chart" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Chart of accounts</Link>
      <PageHead title={d?.account.name ?? "Ledger"} sub={d ? `${d.account.code} · balance ${inr(show(d.closing))} on ${fmtDate(d.to)}` : ""}><CsvButton onClick={csv} /></PageHead>
      <div className="flex flex-wrap items-center gap-2">
        <PeriodPicker from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
        {d && d.parties.length > 0 && <SelectField aria-label="Party" className="rounded-lg border bg-background px-2.5 py-2 text-sm" value={party} onChange={(e) => setParty(e.target.value)}>
          <option value="">Everyone</option>{d.parties.map((p) => <option key={p} value={p}>{p}</option>)}</SelectField>}
      </div>
      {d?.truncated && <p className="text-sm text-amber-700 dark:text-amber-400">Showing the first {d.rows.length.toLocaleString("en-IN")} of {d.total?.toLocaleString("en-IN")} entries. Totals and the closing balance cover them all; pick a shorter period to see the rest.</p>}
      {!d ? <Loading error={err || null} retry={() => setTick((n) => n + 1)} /> : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-sm min-w-[720px]">
            <thead className="bg-muted/40 text-xs text-muted-foreground"><tr className="text-left">
              <th className="px-4 py-2.5 font-medium">Date</th><th className="px-3 py-2.5 font-medium">Entry</th><th className="px-3 py-2.5 font-medium text-right">Debit</th>
              <th className="px-3 py-2.5 font-medium text-right">Credit</th><th className="px-4 py-2.5 font-medium text-right">Balance</th></tr></thead>
            <tbody className="divide-y">
              <tr className="bg-muted/20"><td className="px-4 py-2" /><td className="px-3 py-2 font-medium">Opening balance</td><td /><td /><td className="px-4 py-2 text-right"><Amt v={show(d.opening)} dash={false} /></td></tr>
              {d.rows.map((r) => (
                <tr key={r.id} className="hover:bg-muted/30">
                  <td className="px-4 py-2 whitespace-nowrap">{fmtDate(r.date)}</td>
                  <td className="px-3 py-2 max-w-[360px]"><Link href={sourceHref({ refType: r.refType, refId: r.refId, journalId: r.journalId })} className="block truncate hover:underline">{r.narration ?? KIND_LABEL[r.kind]}</Link>
                    <span className="block text-xs text-muted-foreground truncate">{[KIND_LABEL[r.kind], r.number, r.against && `against ${r.against}`].filter(Boolean).join(" · ")}</span></td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.debit ? inr(r.debit) : ""}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.credit ? inr(r.credit) : ""}</td>
                  <td className="px-4 py-2 text-right"><Amt v={show(r.balance)} dash={false} /></td>
                </tr>
              ))}
              <tr className="font-semibold bg-muted/30"><td className="px-4 py-2.5" /><td className="px-3 py-2.5">Closing balance</td><td className="px-3 py-2.5 text-right tabular-nums">{inr(d.debit)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{inr(d.credit)}</td><td className="px-4 py-2.5 text-right"><Amt v={show(d.closing)} dash={false} /></td></tr>
            </tbody>
          </table>
          {!d.rows.length && <p className="px-4 py-3 text-sm text-muted-foreground">No entries in this period.</p>}
        </div>
      )}
    </Page>
  );
}
