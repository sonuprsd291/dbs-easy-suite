import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { payroll, staff } from "@/lib/hr-db";
import { bad, isDate, notFound, requireHr } from "@/lib/hr-api";
import { accountsOn, postSalary, postSalaryPaid, unpostSalary } from "@/lib/hr-accounts";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const run = payroll.get((await params).id);
  if (!run) return notFound();
  const slips = payroll.slips(run.id);
  // Phone and private link, to send each person their payslip on WhatsApp
  const people = Object.fromEntries(slips.map((s) => { const e = staff.get(s.employeeId); return [s.employeeId, e ? { phone: e.phone, token: e.punchToken } : null]; }).filter(([, v]) => v));
  return NextResponse.json({ run, slips, accounts: accountsOn(), people }, { headers: { "Cache-Control": "private, no-store" } });
}

/** { action: "rebuild" | "finalise" | "reopen" | "paid", fromAccountId?, date? } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const run = payroll.get((await params).id);
  if (!run) return notFound();
  const b = await req.json().catch(() => ({}));
  let note: string | null = null;
  if (b.action === "rebuild") {
    if (run.status !== "draft") return bad("Reopen the month to work it out again");
    payroll.build(run.month, auth.user.id);
  } else if (b.action === "finalise") {
    if (run.status !== "draft") return bad("Already locked");
    // Work it out again first, so attendance, leave and advances changed since the draft are what gets locked
    payroll.build(run.month, auth.user.id);
    const done = payroll.finalise(run.id)!;
    note = await postSalary(done, payroll.slips(run.id), auth.user.id);
  } else if (b.action === "reopen") {
    if (run.status !== "final") return bad(run.status === "paid" ? "This month was already paid" : "It's still a draft");
    payroll.reopen(run.id); await unpostSalary(run.id);
  } else if (b.action === "paid") {
    if (run.status !== "final") return bad("Lock the month first");
    if (accountsOn()) {
      if (typeof b.fromAccountId !== "string") return bad("Pick the account you paid from");
      note = await postSalaryPaid(run, run.totals.net, b.fromAccountId, isDate(b.date) ? b.date : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), auth.user.id);
      if (note) return bad(note);
    }
    payroll.markPaid(run.id);
  } else return bad("Unknown action");
  audit(auth.user.id, `hr.payroll.${b.action}`, run.month);
  return NextResponse.json({ run: payroll.get(run.id), slips: payroll.slips(run.id), note });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const run = payroll.get((await params).id);
  if (!run) return notFound();
  if (run.status !== "draft") return bad("Only a draft can be deleted");
  payroll.remove(run.id);
  audit(auth.user.id, "hr.payroll.delete", run.month);
  return NextResponse.json({ ok: true });
}
