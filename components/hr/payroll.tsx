"use client";

/** Payroll: run a month in one tap, check it, lock it (posts to Accounts), pay, and send payslips on WhatsApp. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Download, IndianRupee, Lock, MessageCircle, Plus, RefreshCw, Trash2, Unlock, Wallet } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { api, Field, ghost, inr, Initials, input, monthLabel, Notice, Page, primary, punchLink, Title, todayIst, useHrMeta, waLink, type Run, type Slip, type SlipData } from "./shared";

const prevMonth = () => { const d = new Date(todayIst() + "T00:00:00Z"); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
const RUN: Record<Run["status"], { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  final: { label: "Locked · to pay", cls: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" },
  paid: { label: "Paid", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
};

export function HrPayroll() {
  const router = useRouter();
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [month, setMonth] = useState(prevMonth());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { void api<{ runs: Run[] }>("/api/hr/payroll").then((r) => r.ok && setRuns(r.data.runs)); }, []);
  const existing = runs?.find((r) => r.month === month);

  async function run() {
    if (existing) { router.push(`/hr/payroll/${existing.id}`); return; }
    setBusy(true);
    const r = await api<{ run: Run }>("/api/hr/payroll", { method: "POST", body: JSON.stringify({ month }) });
    setBusy(false);
    if (r.ok) router.push(`/hr/payroll/${r.data.run.id}`); else setMsg({ ok: false, text: r.data.error ?? "Couldn't run payroll" });
  }

  return (
    <Page>
      <Title title="Payroll" />
      <section className="rounded-3xl bg-[#0b1b3a] p-4 text-white dark:border dark:border-white/10 dark:bg-[#0f2147] md:p-5">
        <p className="text-[13px] text-[#b6c3df]">Run salary for</p>
        <label className="relative mt-1 inline-flex items-center gap-2 font-heading text-[28px] font-extrabold tracking-tight">
          {monthLabel(month)} <ChevronRight className="w-5 h-5 rotate-90 text-[#93bbfd]" />
          <input type="month" aria-label="Month" value={month} max={todayIst().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="absolute inset-0 opacity-0" />
        </label>
        <p className="mt-1 text-[13px] text-[#b6c3df]">Attendance, leave, overtime, PF, ESI, professional tax and advances are all worked out for you.</p>
        <button type="button" disabled={busy} onClick={run} className="m-press mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-bold text-[#0b1b3a] disabled:opacity-60">
          {busy ? "Working it out…" : existing ? <>Open {monthLabel(month)} <ChevronRight className="w-4 h-4" /></> : <><IndianRupee className="w-4 h-4" /> Work out salary</>}
        </button>
      </section>
      {!runs ? <div className="phone-card h-40 animate-pulse" /> : runs.length > 0 && (
        <section>
          <h2 className="m-group-label">Months</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {runs.map((r) => (
              <li key={r.id}><Link href={`/hr/payroll/${r.id}`} className="flex items-center gap-3 px-3.5 py-3 active:bg-muted">
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{monthLabel(r.month)}</span><span className="block text-[13px] text-muted-foreground">{r.totals.staff} staff · gross {inr(r.totals.gross)}</span></span>
                <span className="flex flex-col items-end gap-1"><span className="font-semibold tabular-nums">{inr(r.totals.net)}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${RUN[r.status].cls}`}>{RUN[r.status].label}</span></span>
              </Link></li>
            ))}
          </ul>
        </section>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

type People = Record<string, { phone: string | null; token: string }>;

export function HrPayRun({ id }: { id: string }) {
  const router = useRouter();
  const { meta } = useHrMeta();
  const [d, setD] = useState<{ run: Run; slips: Slip[]; accounts: boolean; people: People } | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [sending, setSending] = useState(false);
  const load = useCallback(() => { void api<{ run: Run; slips: Slip[]; accounts: boolean; people: People }>(`/api/hr/payroll/${id}`).then((r) => (r.ok ? setD(r.data) : router.replace("/hr/payroll"))); }, [id, router]);
  useEffect(load, [load]);
  if (!d) return <Page><div className="phone-card h-96 animate-pulse" /></Page>;
  const { run, slips } = d, t = run.totals;

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    const r = await api<{ note?: string | null }>(`/api/hr/payroll/${id}`, { method: "PATCH", body: JSON.stringify({ action, ...extra }) });
    setBusy("");
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" }); return false; }
    const words: Record<string, string> = { rebuild: "Worked out again", finalise: d!.accounts ? "Locked and added to Accounts" : "Locked", reopen: "Back to draft", paid: "Marked as paid" };
    setMsg(r.data.note ? { ok: false, text: `Locked, but Accounts said: ${r.data.note}` } : { ok: true, text: words[action] });
    load(); return true;
  }

  return (
    <Page>
      <Title back={{ href: "/hr/payroll", label: "Payroll" }} title={monthLabel(run.month)} actions={<span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${RUN[run.status].cls}`}>{RUN[run.status].label}</span>} />
      <section className="rounded-3xl bg-[#0b1b3a] p-4 text-white dark:border dark:border-white/10 dark:bg-[#0f2147] md:p-5">
        <div className="flex items-baseline justify-between text-[13px]"><span className="text-[#b6c3df]">Take-home pay</span><span className="font-semibold text-[#93bbfd]">{t.staff} staff</span></div>
        <div className="mt-1 font-heading text-[36px] font-extrabold leading-tight tracking-tight tabular-nums">{inr(t.net)}</div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[["Gross", t.gross], ["Deductions", t.deductions], ["Cost to you", t.employerCost]].map(([l, v]) => (
            <div key={l as string} className="rounded-2xl bg-white/[.07] p-2.5"><span className="block text-[15px] font-bold tabular-nums">{inr(v as number)}</span><span className="block text-[11px] text-[#b6c3df]">{l as string}</span></div>
          ))}
        </div>
        <p className="mt-3 text-xs text-[#b6c3df]">PF {inr(t.pf)} · ESI {inr(t.esi)} · Prof. tax {inr(t.pt)} · TDS {inr(t.tds)}</p>
      </section>

      {/* What to do next */}
      {run.status === "draft" && (
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <button type="button" disabled={!!busy} onClick={() => act("rebuild")} aria-label="Work out again" className={`${ghost} !px-4`}><RefreshCw className={`w-4 h-4 ${busy === "rebuild" ? "animate-spin" : ""}`} /></button>
          <button type="button" disabled={!!busy} onClick={() => act("finalise")} className={primary}><Lock className="w-4 h-4" />{busy === "finalise" ? "Locking…" : d.accounts ? "Lock and add to Accounts" : "Lock this month"}</button>
        </div>
      )}
      {run.status === "final" && (
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <button type="button" disabled={!!busy} onClick={() => act("reopen")} aria-label="Reopen" className={`${ghost} !px-4`}><Unlock className="w-4 h-4" /></button>
          <button type="button" disabled={!!busy} onClick={() => (d.accounts ? setPaying(true) : act("paid"))} className={primary}><Wallet className="w-4 h-4" /> Mark as paid</button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <a href={`/api/hr/payroll/${id}/bank?kind=bank`} className={`${ghost} !h-11 !text-sm`}><Download className="w-4 h-4" /> Bank sheet</a>
        <a href={`/api/hr/payroll/${id}/bank?kind=statutory`} className={`${ghost} !h-11 !text-sm`}><Download className="w-4 h-4" /> PF / ESI sheet</a>
      </div>
      {run.status !== "draft" && <button type="button" onClick={() => setSending(true)} className={`${ghost} w-full`}><MessageCircle className="w-4 h-4 text-green-600" /> Send payslips on WhatsApp</button>}
      {run.status === "draft" && <p className="text-center text-xs text-muted-foreground">Tap someone to add a bonus or a deduction. Lock the month when it looks right.</p>}

      <ul className="phone-card divide-y divide-border/60 overflow-hidden">
        {slips.map((s) => (
          <li key={s.id}><Link href={`/hr/payslip/${s.id}`} className="flex items-center gap-3 px-3.5 py-3 active:bg-muted">
            <Initials name={s.data.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">{s.data.name}</span>
              <span className="block truncate text-[13px] text-muted-foreground">{s.data.paidDays}/{s.data.daysInMonth} days{s.data.lopDays ? <span className="text-red-600 dark:text-red-400"> · {s.data.lopDays} unpaid</span> : ""}{s.data.extras.length ? " · bonus" : ""}</span>
            </span>
            <span className="text-right"><span className="block font-semibold tabular-nums">{inr(s.net)}</span><span className="block text-xs text-muted-foreground tabular-nums">of {inr(s.data.gross)}</span></span>
          </Link></li>
        ))}
      </ul>
      {run.status === "draft" && <button type="button" onClick={async () => { if (!confirm(`Delete the ${monthLabel(run.month)} draft? Bonuses and deductions typed in are lost.`)) return; const r = await api(`/api/hr/payroll/${id}`, { method: "DELETE" }); if (r.ok) router.push("/hr/payroll"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" }); }} className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-semibold text-muted-foreground"><Trash2 className="w-4 h-4" /> Delete this draft</button>}

      {paying && meta && (
        <PhoneSheet title="Mark as paid" onClose={() => setPaying(false)}>
          <PayForm net={t.net} from={meta.payFrom} busy={busy === "paid"} onPay={async (fromAccountId, date) => { if (await act("paid", { fromAccountId, date })) setPaying(false); }} />
        </PhoneSheet>
      )}
      {sending && (
        <PhoneSheet title="Send payslips" onClose={() => setSending(false)}>
          <p className="-mt-1 mb-3 text-sm text-muted-foreground">Each opens WhatsApp with a message and their private link to the payslip.</p>
          <ul className="m-list mb-2">
            {slips.map((s) => {
              const p = d.people[s.employeeId];
              const href = p ? waLink(p.phone, `Hi ${s.data.name.split(" ")[0]}, your salary for ${monthLabel(run.month)} is ${inr(s.net)}. See your payslip: ${punchLink(p.token)}?payslip=${s.id}`) : "#";
              return (
                <a key={s.id} href={href} target="_blank" rel="noreferrer" className="m-row">
                  <Initials name={s.data.name} size={34} /><span className="flex-1 truncate">{s.data.name}</span>
                  {p?.phone ? <MessageCircle className="w-5 h-5 text-green-600" /> : <span className="text-xs text-muted-foreground">No phone</span>}
                </a>
              );
            })}
          </ul>
        </PhoneSheet>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function PayForm({ net, from, busy, onPay }: { net: number; from: { id: string; name: string }[]; busy: boolean; onPay: (from: string, date: string) => void }) {
  const [acc, setAcc] = useState(from[0]?.id ?? "");
  const [date, setDate] = useState(todayIst());
  return (
    <div className="space-y-4 pb-2">
      <p className="text-2xl font-extrabold tabular-nums">{inr(net)}</p>
      <Field label="Paid from" hint={from.length ? undefined : "Add a bank or cash account in Accounts first"}><select className={input} value={acc} onChange={(e) => setAcc(e.target.value)} disabled={!from.length}>{from.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
      <Field label="Paid on"><input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <button type="button" disabled={busy || !acc} onClick={() => onPay(acc, date)} className={`${primary} w-full`}>{busy ? "Saving…" : "Mark as paid"}</button>
    </div>
  );
}

// ── payslip ──────────────────────────────────────────────────────────────────

/** A payslip, laid out like the paper one. Used by HR and by the staff member's own view. */
export function PayslipView({ d, month, company }: { d: SlipData; month: string; company?: { name: string; address: string | null } }) {
  const rows = Math.max(d.earnings.length, d.deductions.length);
  return (
    <article className="phone-card overflow-hidden print:border-0 print:shadow-none">
      <header className="border-b border-border/60 p-4">
        {company && <p className="font-heading text-lg font-extrabold">{company.name}</p>}
        {company?.address && <p className="text-xs text-muted-foreground">{company.address}</p>}
        <p className="mt-1 text-sm font-semibold">Payslip for {monthLabel(month)}</p>
      </header>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-border/60 p-4 text-sm">
        {[["Name", d.name], ["Code", d.code], ["Job title", d.designation], ["Joined", d.joinedOn], ["UAN", d.uan], ["ESIC", d.esicNo], ["PAN", d.pan], ["Paid by", d.bankAccount ? `${d.bankName ?? "Bank"} ••${d.bankAccount.slice(-4)}` : d.payMode === "cash" ? "Cash" : d.payMode === "upi" ? "UPI" : "Bank transfer"]]
          .filter(([, v]) => v).map(([l, v]) => <div key={l as string} className="min-w-0"><dt className="text-xs text-muted-foreground">{l}</dt><dd className="truncate font-medium">{v}</dd></div>)}
      </dl>
      <div className="grid grid-cols-4 border-b border-border/60 text-center text-sm">
        {[["Days", d.daysInMonth], ["Paid", d.paidDays], ["Unpaid", d.lopDays], ["Leave", d.leaveDays]].map(([l, v]) => <div key={l as string} className="py-3"><p className="text-lg font-bold tabular-nums">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>)}
      </div>
      <div className="grid grid-cols-2 text-sm">
        <div className="border-r border-border/60 p-4"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Earnings</p>
          {Array.from({ length: rows }, (_, i) => d.earnings[i]).filter(Boolean).map((e, i) => <p key={i} className="flex justify-between gap-2 py-0.5"><span className="truncate">{e.name}</span><span className="tabular-nums">{inr(e.amount)}</span></p>)}
          <p className="mt-2 flex justify-between border-t border-border/60 pt-2 font-semibold"><span>Gross</span><span className="tabular-nums">{inr(d.gross)}</span></p>
        </div>
        <div className="p-4"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deductions</p>
          {d.deductions.length ? d.deductions.map((e, i) => <p key={i} className="flex justify-between gap-2 py-0.5"><span className="truncate">{e.name}</span><span className="tabular-nums">{inr(e.amount)}</span></p>) : <p className="text-muted-foreground">None</p>}
          <p className="mt-2 flex justify-between border-t border-border/60 pt-2 font-semibold"><span>Total</span><span className="tabular-nums">{inr(d.totalDeductions)}</span></p>
        </div>
      </div>
      <footer className="flex items-center justify-between bg-emerald-50 p-4 dark:bg-emerald-500/10">
        <span className="font-semibold">Take-home pay</span><span className="font-heading text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">{inr(d.net)}</span>
      </footer>
      {d.employer.length > 0 && <p className="px-4 py-2 text-xs text-muted-foreground">Paid by the employer on top: {d.employer.map((e) => `${e.name.replace("Employer ", "")} ${inr(e.amount)}`).join(" · ")}</p>}
    </article>
  );
}

export function HrPayslip({ id }: { id: string }) {
  const [d, setD] = useState<{ slip: Slip; run: { id: string; month: string; status: Run["status"] }; company: { name: string; address: string | null } } | null>(null);
  const [edit, setEdit] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { meta } = useHrMeta();
  const load = useCallback(() => { void api<NonNullable<typeof d>>(`/api/hr/payslip/${id}`).then((r) => r.ok && setD(r.data)); }, [id]);
  useEffect(load, [load]);
  if (!d) return <Page><div className="phone-card h-96 animate-pulse" /></Page>;
  const manager = meta?.role === "manager";
  return (
    <Page>
      <Title back={manager ? { href: `/hr/payroll/${d.run.id}`, label: monthLabel(d.run.month) } : { href: "/hr/me", label: "Me" }} title={d.slip.data.name}
        actions={manager && d.run.status === "draft" ? <button type="button" onClick={() => setEdit(true)} className="m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> Bonus / deduction</button> : undefined} />
      <PayslipView d={d.slip.data} month={d.slip.month} company={d.company} />
      {edit && <ExtrasSheet slip={d.slip} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); setMsg({ ok: true, text: "Payslip updated" }); load(); }} onError={(t) => setMsg({ ok: false, text: t })} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function ExtrasSheet({ slip, onClose, onSaved, onError }: { slip: Slip; onClose: () => void; onSaved: () => void; onError: (t: string) => void }) {
  type L = { name: string; amount: string };
  const toL = (xs: { name: string; amount: number }[]): L[] => xs.map((x) => ({ name: x.name, amount: String(x.amount / 100) }));
  const [extras, setExtras] = useState<L[]>(slip.data.extras.length ? toL(slip.data.extras) : [{ name: "Bonus", amount: "" }]);
  const [ded, setDed] = useState<L[]>(toL(slip.data.otherDeductions));
  const [busy, setBusy] = useState(false);
  const list = (xs: L[], set: (v: L[]) => void, placeholder: string) => (
    <div className="space-y-2">
      {xs.map((x, i) => (
        <div key={i} className="grid grid-cols-[1fr_7rem_auto] gap-2">
          <input className={input} value={x.name} onChange={(e) => set(xs.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} placeholder={placeholder} />
          <input inputMode="decimal" className={input} value={x.amount} onChange={(e) => set(xs.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} placeholder="₹" />
          <button type="button" aria-label="Remove" onClick={() => set(xs.filter((_, j) => j !== i))} className="grid size-12 place-items-center text-muted-foreground"><Trash2 className="w-4 h-4" /></button>
        </div>
      ))}
    </div>
  );
  return (
    <PhoneSheet title="Bonus and deductions" onClose={onClose}>
      <div className="space-y-5 pb-2">
        <section><p className="m-group-label !px-0">Extra pay</p>{list(extras, setExtras, "Bonus, arrears…")}<button type="button" onClick={() => setExtras([...extras, { name: "", amount: "" }])} className="mt-2 text-[13px] font-semibold text-indigo-600">+ Add</button></section>
        <section><p className="m-group-label !px-0">Deductions</p>{list(ded, setDed, "Damage, canteen…")}<button type="button" onClick={() => setDed([...ded, { name: "", amount: "" }])} className="mt-2 text-[13px] font-semibold text-indigo-600">+ Add</button></section>
        <button type="button" disabled={busy} className={`${primary} w-full`} onClick={async () => {
          setBusy(true);
          const r = await api(`/api/hr/payslip/${slip.id}`, { method: "PATCH", body: JSON.stringify({ extras: extras.filter((x) => x.amount), otherDeductions: ded.filter((x) => x.amount) }) });
          setBusy(false); if (r.ok) onSaved(); else onError(r.data.error ?? "Couldn't save");
        }}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </PhoneSheet>
  );
}

