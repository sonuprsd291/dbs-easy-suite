"use client";

/** Staff: the list, someone's page (month calendar, leave, advances, payslips, punch link) and the add / edit form. */
import { HrLetterAi } from "@/components/hr/hr-ai";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, IndianRupee, MessageCircle, Pencil, Phone, Plus, RefreshCw, Trash2, UsersRound, Wallet } from "lucide-react";
import { ChipRow, PhoneSearch, PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { monthlyGross } from "@/lib/hr-pay";
import {
  api, DAY, DOW, Empty, Field, fmtDay, ghost, inr, Initials, input, monthLabel, Notice, Page, primary, punchLink, rupees, Seg, StatePill, Title, Toggle, todayIst, useHrMeta, waLink,
  type Employee, type TodayState,
} from "./shared";

type Row = { id: string; code: string | null; name: string; phone: string | null; designation: string | null; department: string | null; status: string; joinedOn: string | null; monthly: number; today: TodayState | null; userId: string | null };

export function HrStaff() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [f, setF] = useState<"active" | "left">("active");
  useEffect(() => { void api<{ staff: Row[] }>("/api/hr/staff").then((r) => r.ok && setRows(r.data.staff)); }, []);
  usePhoneAction({ label: "Add staff", icon: Plus, href: "/hr/staff/new" });
  const shown = (rows ?? []).filter((r) => r.status === f && (!q.trim() || [r.name, r.code, r.phone, r.designation, r.department].some((x) => (x ?? "").toLowerCase().includes(q.trim().toLowerCase()))));
  const payroll = (rows ?? []).filter((r) => r.status === "active").reduce((t, r) => t + r.monthly, 0);
  return (
    <Page>
      <Title title="Staff" eyebrow={rows ? `${rows.filter((r) => r.status === "active").length} people · ${inr(payroll)} a month` : undefined}
        actions={<Link href="/hr/staff/new" className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> Add staff</Link>} />
      <PhoneSearch value={q} onChange={setQ} placeholder="Search name, code or phone" label="Search staff" />
      <ChipRow label="Show" value={f} onChange={setF} items={[{ id: "active", label: "Working", count: rows?.filter((r) => r.status === "active").length }, { id: "left", label: "Left", count: rows?.filter((r) => r.status === "left").length }]} />
      {!rows ? <div className="phone-card h-64 animate-pulse" /> : !shown.length ? (
        <Empty icon={UsersRound} title={rows.length ? "Nobody here" : "Add your first staff member"} text={rows.length ? undefined : "Name, phone and monthly salary is enough to start. Everything else can wait."}>
          {!rows.length && <Link href="/hr/staff/new" className={primary}>Add staff</Link>}
        </Empty>
      ) : (
        <ul className="phone-card divide-y divide-border/60 overflow-hidden">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={`/hr/staff/${r.id}`} className="flex items-center gap-3 px-3.5 py-3 active:bg-muted">
                <Initials name={r.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{[r.designation, r.code].filter(Boolean).join(" · ") || "–"}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-[15px] font-semibold tabular-nums">{r.monthly ? inr(r.monthly) : <span className="text-amber-600">No salary</span>}</span>
                  {r.today && r.status === "active" && <StatePill s={r.today} />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

// ── someone's page ───────────────────────────────────────────────────────────

type Advance = { id: string; kind: "advance" | "loan"; amount: number; monthlyCut: number; recovered: number; givenOn: string; note: string | null; status: "open" | "closed" };
type Profile = {
  employee: Employee; balances: { id: string; name: string; perYear: number; used: number; pending: number; left: number | null; paid: boolean }[];
  advances: Advance[]; payslips: { id: string; month: string; net: number; status: string }[];
};

export function HrPerson({ id }: { id: string }) {
  const router = useRouter();
  const [p, setP] = useState<Profile | null>(null);
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const [cal, setCal] = useState<{ days: string[] } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [giving, setGiving] = useState(false);
  const load = useCallback(() => { void api<Profile>(`/api/hr/staff/${id}`).then((r) => (r.ok ? setP(r.data) : router.replace("/hr/staff"))); }, [id, router]);
  useEffect(load, [load]);
  useEffect(() => { setCal(null); void api<{ days: string[] }>(`/api/hr/attendance?employeeId=${id}&month=${month}`).then((r) => r.ok && setCal(r.data)); }, [id, month]);
  if (!p) return <Page><div className="phone-card h-96 animate-pulse" /></Page>;
  const e = p.employee, link = punchLink(e.punchToken);
  const firstDow = new Date(month + "-01T00:00:00Z").getUTCDay();
  const past = (cal?.days ?? []).filter((_, i) => `${month}-${String(i + 1).padStart(2, "0")}` <= todayIst());
  const count = (k: string[]) => past.filter((d) => k.includes(d)).length + (k.includes("present") ? past.filter((d) => d === "half").length / 2 : 0);

  async function copy() { try { await navigator.clipboard.writeText(link); setMsg({ ok: true, text: "Link copied" }); } catch { setMsg({ ok: false, text: link }); } }
  async function newLink() { if (!confirm(`Make a new link for ${e.name}? The link they have now will stop working.`)) return; const r = await api(`/api/hr/staff/${id}`, { method: "PATCH", body: JSON.stringify({ newLink: true }) }); if (r.ok) { setMsg({ ok: true, text: "New link made. The old one no longer works." }); load(); } }

  return (
    <Page>
      <Title back={{ href: "/hr/staff", label: "Staff" }} title="" />
      <section className="-mt-8 flex flex-col items-center text-center">
        <Initials name={e.name} size={76} />
        <h1 className="mt-3 font-heading text-[26px] font-extrabold tracking-tight">{e.name}</h1>
        <p className="text-[13px] text-muted-foreground">{[e.designation, e.department, e.code].filter(Boolean).join(" · ")}{e.status === "left" ? " · Left" : ""}</p>
        <p className="mt-1 text-[15px] font-semibold tabular-nums">{inr(monthlyGross(e.salary))} <span className="font-normal text-muted-foreground">a month</span></p>
      </section>
      <div className="grid grid-cols-4 gap-2">
        {[
          e.phone ? { l: "Call", i: Phone, href: `tel:${e.phone}`, tone: "bg-indigo-600 text-white" } : null,
          { l: "Send link", i: MessageCircle, href: waLink(e.phone, `Hi ${e.name.split(" ")[0]}, use this link to punch in and out, ask for leave and see your payslips: ${link}`), tone: "bg-green-600 text-white" },
          { l: "Copy link", i: Copy, onClick: copy, tone: "bg-card border border-border/70" },
          { l: "Edit", i: Pencil, href: `/hr/staff/${id}/edit`, tone: "bg-card border border-border/70" },
        ].filter((x): x is NonNullable<typeof x> => !!x).map((a) => {
          const inner = <><span className={`grid size-12 place-items-center rounded-full ${a.tone}`}><a.i className="w-5 h-5" /></span><span className="text-xs font-semibold">{a.l}</span></>;
          return "onClick" in a && a.onClick ? <button key={a.l} type="button" onClick={a.onClick} className="m-press flex flex-col items-center gap-1.5">{inner}</button>
            : <a key={a.l} href={a.href} target={a.href?.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="m-press flex flex-col items-center gap-1.5">{inner}</a>;
        })}
      </div>

      {/* This month */}
      <section className="phone-card p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{monthLabel(month)}</h2>
          <input type="month" aria-label="Month" value={month} max={todayIst().slice(0, 7)} onChange={(x) => x.target.value && setMonth(x.target.value)} className="h-9 rounded-xl border border-border/70 bg-card px-2 text-sm" />
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2 text-center">
          {[["Present", ["present"]], ["Absent", ["absent"]], ["Leave", ["leave", "unpaid"]], ["Off", ["weekoff", "holiday"]]].map(([l, k]) => (
            <div key={l as string} className="rounded-2xl bg-muted/60 py-2"><span className="block text-lg font-bold tabular-nums">{cal ? count(k as string[]) : "–"}</span><span className="text-[11px] text-muted-foreground">{l as string}</span></div>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px]">
          {DOW.map((d) => <span key={d} className="text-muted-foreground">{d[0]}</span>)}
          {Array.from({ length: firstDow }, (_, i) => <span key={`b${i}`} />)}
          {(cal?.days ?? []).map((k, i) => { const future = `${month}-${String(i + 1).padStart(2, "0")}` > todayIst(); return <span key={i} title={DAY[k]?.label} className={`grid aspect-square place-items-center rounded-lg font-semibold ${future ? "text-muted-foreground/60" : DAY[k]?.cls ?? ""}`}>{i + 1}</span>; })}
        </div>
      </section>

      <section>
        <h2 className="m-group-label">Leave this year</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {p.balances.map((b) => (
            <div key={b.id} className="phone-card p-3">
              <p className="text-[13px] text-muted-foreground">{b.name}</p>
              <p className="text-lg font-bold tabular-nums">{b.left != null ? <>{b.left}<span className="text-sm font-medium text-muted-foreground"> left</span></> : <>{b.used}<span className="text-sm font-medium text-muted-foreground"> taken</span></>}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-baseline justify-between"><h2 className="m-group-label">Advances and loans</h2><button type="button" onClick={() => setGiving(true)} className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">Give advance</button></div>
        {!p.advances.length ? <p className="phone-card px-4 py-3 text-sm text-muted-foreground">None. Advances are taken back from salary in instalments.</p> : (
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {p.advances.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-3.5 py-3">
                <span className="grid size-10 place-items-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"><Wallet className="w-[18px] h-[18px]" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{inr(a.amount)} {a.kind}</span>
                  <span className="block text-[13px] text-muted-foreground">{fmtDay(a.givenOn, { day: "numeric", month: "short", year: "numeric" })} · {inr(a.monthlyCut)}/month · {a.status === "closed" ? "Repaid" : `${inr(a.amount - a.recovered)} left`}</span>
                </span>
                {!a.recovered && <button type="button" aria-label="Delete" onClick={async () => { if (!confirm(`Delete this ${inr(a.amount)} ${a.kind}?`)) return; const r = await api(`/api/hr/advances/${a.id}`, { method: "DELETE" }); if (!r.ok) setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" }); load(); }} className="grid size-9 place-items-center rounded-full text-muted-foreground"><Trash2 className="w-4 h-4" /></button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {p.payslips.length > 0 && (
        <section>
          <h2 className="m-group-label">Payslips</h2>
          <ul className="phone-card divide-y divide-border/60 overflow-hidden">
            {p.payslips.map((s) => (
              <li key={s.id}><Link href={`/hr/payslip/${s.id}`} className="flex items-center gap-3 px-3.5 py-3 active:bg-muted">
                <span className="grid size-10 place-items-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"><IndianRupee className="w-[18px] h-[18px]" /></span>
                <span className="flex-1 text-[15px] font-semibold">{monthLabel(s.month)}</span><span className="font-semibold tabular-nums">{inr(s.net)}</span>
              </Link></li>
            ))}
          </ul>
        </section>
      )}

      <section className="phone-card p-4 text-sm">
        <h2 className="mb-2 font-semibold">Punch-in link</h2>
        <p className="text-muted-foreground">{e.name.split(" ")[0]} opens this on their phone to punch in with a selfie, ask for leave and see payslips. No login needed. Keep it private.</p>
        <p className="mt-2 break-all rounded-xl bg-muted/60 px-3 py-2 font-mono text-xs">{link}</p>
        <button type="button" onClick={newLink} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground"><RefreshCw className="w-3.5 h-3.5" /> Make a new link (stops the old one)</button>
      </section>

      <HrLetterAi id={id} />

      {giving && <GiveAdvance id={id} onClose={() => setGiving(false)} onDone={() => { setGiving(false); setMsg({ ok: true, text: "Advance added" }); load(); }} onError={(t) => setMsg({ ok: false, text: t })} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function GiveAdvance({ id, onClose, onDone, onError }: { id: string; onClose: () => void; onDone: () => void; onError: (t: string) => void }) {
  const [kind, setKind] = useState<"advance" | "loan">("advance");
  const [amount, setAmount] = useState("");
  const [cut, setCut] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <PhoneSheet title="Give an advance" onClose={onClose}>
      <form className="space-y-4 pb-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await api("/api/hr/advances", { method: "POST", body: JSON.stringify({ employeeId: id, kind, amount, monthlyCut: cut || amount, note }) }); setBusy(false); if (r.ok) onDone(); else onError(r.data.error ?? "Couldn't save"); }}>
        <Seg label="Kind" value={kind} onChange={setKind} items={[{ id: "advance", label: "Salary advance" }, { id: "loan", label: "Loan" }]} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)"><input inputMode="decimal" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="5000" required /></Field>
          <Field label="Take back each month (₹)"><input inputMode="decimal" className={input} value={cut} onChange={(e) => setCut(e.target.value)} placeholder={amount || "1000"} /></Field>
        </div>
        <Field label="Note (optional)"><input className={input} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
        <button type="submit" disabled={busy || !amount} className={`${primary} w-full`}>{busy ? "Saving…" : "Give advance"}</button>
      </form>
    </PhoneSheet>
  );
}

// ── add / edit ───────────────────────────────────────────────────────────────

const blank: Partial<Employee> = { name: "", phone: "", designation: "", department: "", joinedOn: todayIst(), gender: null, shiftId: null, weeklyOff: null, track: true, payMode: "bank",
  salary: { basic: 0, hra: 0, allowances: [] }, pfOn: true, esiOn: true, ptOn: true, tdsMonthly: 0, otEligible: false, otRate: 0, status: "active" };

export function HrStaffForm({ id }: { id?: string }) {
  const router = useRouter();
  const { meta } = useHrMeta();
  const [e, setE] = useState<Partial<Employee> | null>(id ? null : blank);
  const [total, setTotal] = useState("");
  const [split, setSplit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (id) void api<Profile>(`/api/hr/staff/${id}`).then((r) => { if (r.ok) { setE(r.data.employee); setTotal(rupees(monthlyGross(r.data.employee.salary))); setSplit(true); } }); }, [id]);
  const set = <K extends keyof Employee>(k: K, v: Employee[K] | null) => setE((x) => ({ ...x, [k]: v }));
  const sal = e?.salary ?? { basic: 0, hra: 0, allowances: [] };
  // One monthly figure is enough: split it 50% basic, 20% HRA, rest special allowance (change it if you like)
  const quick = useMemo(() => { const t = Math.round(Number(total.replace(/[₹,\s]/g, "")) * 100) || 0; const b = Math.round(t * 0.5 / 100) * 100, h = Math.round(t * 0.2 / 100) * 100; return { basic: b, hra: h, allowances: t - b - h ? [{ name: "Special allowance", amount: t - b - h }] : [] }; }, [total]);
  if (!e || !meta) return <Page><div className="phone-card h-96 animate-pulse" /></Page>;

  async function save() {
    setBusy(true); setErr("");
    const s = split ? sal : quick;
    const body = { ...e, salary: { basic: s.basic / 100, hra: s.hra / 100, allowances: s.allowances.map((a) => ({ name: a.name, amount: a.amount / 100 })) }, tdsMonthly: (e!.tdsMonthly ?? 0) / 100, otRate: (e!.otRate ?? 0) / 100 };
    const r = await api<{ employee: Employee }>(id ? `/api/hr/staff/${id}` : "/api/hr/staff", { method: id ? "PATCH" : "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    router.push(`/hr/staff/${r.data.employee.id}`);
  }
  async function remove() {
    if (!confirm(`Delete ${e!.name}? Their attendance, leave and advances are deleted too. If they've left, turn on "Has left" instead.`)) return;
    const r = await api(`/api/hr/staff/${id}`, { method: "DELETE" });
    if (r.ok) router.push("/hr/staff"); else setErr(r.data.error ?? "Couldn't delete");
  }
  const money = (p: number) => (p ? String(p / 100) : "");
  const toP = (v: string) => Math.round(Number(v.replace(/[₹,\s]/g, "")) * 100) || 0;

  return (
    <Page>
      <Title back={{ href: id ? `/hr/staff/${id}` : "/hr/staff", label: id ? e.name ?? "Back" : "Staff" }} title={id ? "Edit details" : "Add staff"} />
      <form className="space-y-6" onSubmit={(x) => { x.preventDefault(); void save(); }}>
        <section className="space-y-3">
          <Field label="Full name"><input className={input} value={e.name ?? ""} onChange={(x) => set("name", x.target.value)} required autoFocus={!id} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone"><input type="tel" inputMode="tel" className={input} value={e.phone ?? ""} onChange={(x) => set("phone", x.target.value)} placeholder="98765 43210" /></Field>
            <Field label="Job title"><input className={input} value={e.designation ?? ""} onChange={(x) => set("designation", x.target.value)} placeholder="Technician" /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Joined on"><input type="date" className={input} value={e.joinedOn ?? ""} onChange={(x) => set("joinedOn", x.target.value)} /></Field>
            <Field label="Gender" hint="Some states' professional tax depends on it"><select className={input} value={e.gender ?? ""} onChange={(x) => set("gender", (x.target.value || null) as Employee["gender"])}><option value="">–</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></Field>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="m-group-label !p-0">Salary</h2>
          {!split ? (
            <>
              <Field label="Monthly salary (₹)" hint={total ? `Basic ${inr(quick.basic)} · HRA ${inr(quick.hra)} · Special ${inr(quick.allowances[0]?.amount ?? 0)}` : "We split it into basic, HRA and allowance for you"}>
                <input inputMode="decimal" className={`${input} text-lg font-semibold`} value={total} onChange={(x) => setTotal(x.target.value)} placeholder="18000" />
              </Field>
              <button type="button" onClick={() => { set("salary", quick); setSplit(true); }} className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">Set basic, HRA and allowances myself</button>
            </>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Basic (₹)"><input inputMode="decimal" className={input} value={money(sal.basic)} onChange={(x) => set("salary", { ...sal, basic: toP(x.target.value) })} /></Field>
                <Field label="HRA (₹)"><input inputMode="decimal" className={input} value={money(sal.hra)} onChange={(x) => set("salary", { ...sal, hra: toP(x.target.value) })} /></Field>
              </div>
              {sal.allowances.map((a, i) => (
                <div key={i} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
                  <Field label="Allowance"><input className={input} value={a.name} onChange={(x) => set("salary", { ...sal, allowances: sal.allowances.map((y, j) => (j === i ? { ...y, name: x.target.value } : y)) })} /></Field>
                  <Field label="₹"><input inputMode="decimal" className={input} value={money(a.amount)} onChange={(x) => set("salary", { ...sal, allowances: sal.allowances.map((y, j) => (j === i ? { ...y, amount: toP(x.target.value) } : y)) })} /></Field>
                  <button type="button" aria-label="Remove" onClick={() => set("salary", { ...sal, allowances: sal.allowances.filter((_, j) => j !== i) })} className="grid size-12 place-items-center rounded-2xl text-muted-foreground"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => set("salary", { ...sal, allowances: [...sal.allowances, { name: "Allowance", amount: 0 }] })} className="text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">+ Add allowance</button>
                <span className="text-sm font-semibold">Total {inr(monthlyGross(sal))}</span>
              </div>
            </div>
          )}
          <div className="m-list">
            <Toggle on={!!e.pfOn} onChange={(v) => set("pfOn", v)} label="PF" hint="12% of basic (up to ₹15,000) from them, and the same from you" />
            <Toggle on={!!e.esiOn} onChange={(v) => set("esiOn", v)} label="ESI" hint="Only while salary is ₹21,000 or less" />
            <Toggle on={!!e.ptOn} onChange={(v) => set("ptOn", v)} label="Professional tax" hint={`By state: ${meta.ptStates.find((s) => s.id === meta.settings.statutory.ptState)?.name ?? "set in HR settings"}`} />
            <Toggle on={!!e.otEligible} onChange={(v) => set("otEligible", v)} label="Pay overtime" hint="Extra hours after the shift, from their punches" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="TDS each month (₹)" hint="Income tax to hold back, if any"><input inputMode="decimal" className={input} value={money(e.tdsMonthly ?? 0)} onChange={(x) => set("tdsMonthly", toP(x.target.value))} placeholder="0" /></Field>
            {e.otEligible && <Field label="Overtime per hour (₹)" hint="Blank = worked out from salary"><input inputMode="decimal" className={input} value={money(e.otRate ?? 0)} onChange={(x) => set("otRate", toP(x.target.value))} /></Field>}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="m-group-label !p-0">Work</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shift"><select className={input} value={e.shiftId ?? ""} onChange={(x) => set("shiftId", x.target.value || null)}>{meta.settings.shifts.map((s, i) => <option key={s.id} value={i === 0 ? "" : s.id}>{s.name} {s.start}–{s.end}</option>)}</select></Field>
            <Field label="Department"><input className={input} value={e.department ?? ""} onChange={(x) => set("department", x.target.value)} /></Field>
          </div>
          <Field label="Weekly off">
            <div className="flex flex-wrap gap-1.5">
              {DOW.map((d, i) => { const offs = e.weeklyOff ?? meta.settings.weeklyOff; const on = offs.includes(i); return (
                <button key={d} type="button" aria-pressed={on} onClick={() => set("weeklyOff", on ? offs.filter((x) => x !== i) : [...offs, i])} className={`m-press h-10 w-11 rounded-xl text-sm font-semibold ${on ? "bg-[#0b1b3a] text-white dark:bg-white dark:text-slate-900" : "border border-border/70 bg-card"}`}>{d}</button>
              ); })}
            </div>
          </Field>
          <div className="m-list"><Toggle on={!!e.track} onChange={(v) => set("track", v)} label="Track attendance" hint="Off = paid every day unless on unpaid leave (e.g. managers)" /></div>
          {meta.users.length > 0 && (
            <Field label="Also a user of the suite?" hint="Link them so they can punch in from inside the app">
              <select className={input} value={e.userId ?? ""} onChange={(x) => set("userId", x.target.value || null)}><option value="">No</option>{meta.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
            </Field>
          )}
        </section>

        <details className="phone-card p-4" open={!!id}>
          <summary className="cursor-pointer font-semibold">Bank, PF and ID details</summary>
          <div className="mt-3 space-y-3">
            <Field label="Paid by"><Seg label="Paid by" value={(e.payMode ?? "bank") as "bank" | "cash" | "upi"} onChange={(v) => set("payMode", v)} items={[{ id: "bank", label: "Bank" }, { id: "upi", label: "UPI" }, { id: "cash", label: "Cash" }]} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Bank"><input className={input} value={e.bankName ?? ""} onChange={(x) => set("bankName", x.target.value)} /></Field>
              <Field label="IFSC"><input className={`${input} uppercase`} value={e.ifsc ?? ""} onChange={(x) => set("ifsc", x.target.value)} maxLength={11} /></Field>
            </div>
            <Field label="Account number"><input inputMode="numeric" className={input} value={e.bankAccount ?? ""} onChange={(x) => set("bankAccount", x.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="UAN (PF)"><input inputMode="numeric" className={input} value={e.uan ?? ""} onChange={(x) => set("uan", x.target.value)} /></Field>
              <Field label="ESIC number"><input inputMode="numeric" className={input} value={e.esicNo ?? ""} onChange={(x) => set("esicNo", x.target.value)} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="PAN"><input className={`${input} uppercase`} value={e.pan ?? ""} onChange={(x) => set("pan", x.target.value)} maxLength={10} /></Field>
              <Field label="Aadhaar (last 4)" hint="Only the last 4 digits are kept"><input inputMode="numeric" className={input} value={e.aadhaarLast4 ?? ""} onChange={(x) => set("aadhaarLast4", x.target.value)} maxLength={14} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Employee code"><input className={input} value={e.code ?? ""} onChange={(x) => set("code", x.target.value)} placeholder="Auto" /></Field>
              <Field label="Date of birth"><input type="date" className={input} value={e.dob ?? ""} onChange={(x) => set("dob", x.target.value)} /></Field>
            </div>
          </div>
        </details>

        {id && (
          <section className="space-y-2">
            <div className="m-list"><Toggle on={e.status === "left"} onChange={(v) => set("status", v ? "left" : "active")} label="Has left" hint="Stops attendance and future payroll; keeps their history" /></div>
            {e.status === "left" && <Field label="Last working day"><input type="date" className={input} value={e.leftOn ?? todayIst()} onChange={(x) => set("leftOn", x.target.value)} /></Field>}
          </section>
        )}
        {err && <p role="alert" className="text-sm font-medium text-red-600">{err}</p>}
        <div className="sticky bottom-[calc(var(--mobile-nav-h,0px)+12px)] z-10 md:static"><button type="submit" disabled={busy || !e.name?.trim()} className={`${primary} w-full shadow-lg md:shadow-none`}>{busy ? "Saving…" : id ? "Save" : "Add staff"}</button></div>
        {id && <button type="button" onClick={remove} className={`${ghost} w-full !text-red-600`}>Delete (only if added by mistake)</button>}
      </form>
    </Page>
  );
}
