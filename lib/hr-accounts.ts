/**
 * HR → Accounts hand-off: when a month's payroll is locked, the salary goes into the books; when it's marked
 * paid, the payment does too. Only when Accounts is switched on. Rebuilt (not duplicated) if done again.
 */
import { enabledModules } from "@/lib/licence";
import type { PayRun, Payslip } from "@/lib/hr-db";

const LIABILITIES: [string, string, string][] = [
  // [find by name, create as, code to start from]
  ["PF Payable", "PF Payable", "2320"],
  ["ESI Payable", "ESI Payable", "2330"],
  ["Professional Tax Payable", "Professional Tax Payable", "2340"],
];

export const accountsOn = () => enabledModules().includes("accounts");

async function ac() {
  const m = await import("@/lib/accounts-db");
  const find = (name: string) => m.accounts.list().find((a) => a.name.toLowerCase() === name.toLowerCase()) ?? null;
  const need = (name: string, code: string, type: "liability" | "expense" | "asset", sub: string) => {
    const hit = find(name);
    if (hit) return hit.id;
    const codes = new Set(m.accounts.list(true).map((a) => a.code));
    let c = code; while (codes.has(c)) c = String(Number(c) + 1);
    return m.accounts.create({ code: c, name, type, sub, description: "Made by HR payroll", bankName: null, accountNo: null, ifsc: null, openingBalance: 0 }).id;
  };
  return { m, find, need };
}

/** Money accounts salary can be paid from (cash, banks). */
export async function payFromAccounts(): Promise<{ id: string; name: string }[]> {
  if (!accountsOn()) return [];
  const { m } = await ac();
  return m.accounts.list().filter((a) => m.isMoneyAccount(a)).map((a) => ({ id: a.id, name: a.name }));
}

const lastDay = (month: string) => { const [y, mo] = month.split("-").map(Number); return `${month}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };
const label = (month: string) => new Date(month + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

/** The salary expense for the month. Returns an error message if the books refused it (e.g. a locked period). */
export async function postSalary(run: PayRun, slips: Payslip[], by: string | null): Promise<string | null> {
  if (!accountsOn() || !slips.length) return null;
  try {
    const { m, need } = await ac();
    const date = lastDay(run.month);
    const lock = m.lockError(date); if (lock) return lock;
    const sum = (f: (s: Payslip) => number) => slips.reduce((t, s) => t + f(s), 0);
    const ded = (n: string) => sum((s) => s.data.deductions.filter((d) => d.name === n).reduce((t, d) => t + d.amount, 0));
    const er = (n: string) => sum((s) => s.data.employer.filter((d) => d.name === n).reduce((t, d) => t + d.amount, 0));
    const adv = sum((s) => s.data.deductions.filter((d) => d.ref).reduce((t, d) => t + d.amount, 0));
    const salaries = need("Salaries and Employee Wages", "6010", "expense", "expense");
    const payable = need("Salaries Payable", "2300", "liability", "current");
    const [pfAc, esiAc, ptAc] = LIABILITIES.map(([n, , code]) => need(n, code, "liability", "current"));
    const tdsAc = m.accounts.sys("tds_pay").id;
    const advAc = need("Employee Advance", "1300", "asset", "current");
    const gross = sum((s) => s.data.gross), pfTotal = ded("PF") + er("Employer PF"), esiTotal = ded("ESI") + er("Employer ESI");
    const known = new Set(["PF", "ESI", "Professional tax", "TDS"]);
    // Other deductions typed in on the payroll (e.g. damages) reduce the expense
    const other = sum((s) => s.data.deductions.filter((d) => !d.ref && !known.has(d.name)).reduce((t, d) => t + d.amount, 0));
    const lines: { accountId: string; debit?: number; credit?: number; memo?: string }[] = [
      { accountId: salaries, debit: gross + er("Employer PF") + er("Employer ESI") - other, memo: other ? "Gross salary and employer PF/ESI, less other deductions" : "Gross salary and employer PF/ESI" },
      { accountId: payable, credit: sum((s) => s.net), memo: "Net pay to staff" },
      { accountId: pfAc, credit: pfTotal, memo: "Employee + employer PF" },
      { accountId: esiAc, credit: esiTotal, memo: "Employee + employer ESI" },
      { accountId: ptAc, credit: ded("Professional tax") },
      { accountId: tdsAc, credit: ded("TDS"), memo: "TDS on salary" },
      { accountId: advAc, credit: adv, memo: "Advances taken back" },
    ];
    m.replaceSrc(`payroll:${run.id}`, { date, kind: "journal", narration: `Salary for ${label(run.month)} (${slips.length} staff)`, refType: "payroll", refId: run.id, createdBy: by }, lines);
    return null;
  } catch (e) { return e instanceof Error ? e.message : "Couldn't post to Accounts"; }
}

/** Paying the salary out of a bank or cash account. */
export async function postSalaryPaid(run: PayRun, net: number, fromAccountId: string, date: string, by: string | null): Promise<string | null> {
  if (!accountsOn() || !net) return null;
  try {
    const { m, need } = await ac();
    const lock = m.lockError(date); if (lock) return lock;
    if (!m.accounts.get(fromAccountId)) return "Pick the account you paid from";
    m.replaceSrc(`payroll-paid:${run.id}`, { date, kind: "journal", narration: `Salary paid for ${label(run.month)}`, refType: "payroll", refId: run.id, createdBy: by },
      [{ accountId: need("Salaries Payable", "2300", "liability", "current"), debit: net }, { accountId: fromAccountId, credit: net }]);
    return null;
  } catch (e) { return e instanceof Error ? e.message : "Couldn't post to Accounts"; }
}

/** Take the month back out of the books (payroll reopened). */
export async function unpostSalary(runId: string) {
  if (!accountsOn()) return;
  const { m } = await ac();
  m.unpostSrc(`payroll:${runId}`); m.unpostSrc(`payroll-paid:${runId}`);
}
