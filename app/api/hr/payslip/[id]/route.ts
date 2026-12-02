import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { payroll, staff } from "@/lib/hr-db";
import { bad, companyName, notFound, paise, requireHr } from "@/lib/hr-api";

type Ctx = { params: Promise<{ id: string }> };

/** A payslip: managers any; staff their own (once the month is locked). */
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const p = payroll.slip((await params).id);
  if (!p) return notFound();
  const run = payroll.get(p.runId)!;
  if (auth.role !== "manager") { const e = staff.get(p.employeeId); if (!e || e.userId !== auth.user.id || run.status === "draft") return notFound(); }
  return NextResponse.json({ slip: p, run: { id: run.id, month: run.month, status: run.status }, company: companyName() }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Extras and deductions on one slip while the month is a draft: { extras: [{name, amount}], otherDeductions: [...] } (rupees). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const p = payroll.slip((await params).id);
  if (!p) return notFound();
  if (payroll.get(p.runId)?.status !== "draft") return bad("Reopen the month to change payslips");
  const b = await req.json().catch(() => ({}));
  const clean = (v: unknown) => {
    const out: { name: string; amount: number }[] = [];
    for (const x of Array.isArray(v) ? (v as Record<string, unknown>[]).slice(0, 10) : []) {
      const a = paise(x?.amount); if (isNaN(a)) return null;
      if (a) out.push({ name: (typeof x.name === "string" && x.name.trim().slice(0, 60)) || "Other", amount: a });
    }
    return out;
  };
  const extras = clean(b.extras), other = clean(b.otherDeductions);
  if (!extras || !other) return bad("Amounts must be numbers");
  const out = payroll.setExtras(p.id, extras, other);
  audit(auth.user.id, "hr.payslip.edit", `${p.data.name} ${p.month}`);
  return NextResponse.json({ slip: out, run: payroll.get(p.runId) });
}
