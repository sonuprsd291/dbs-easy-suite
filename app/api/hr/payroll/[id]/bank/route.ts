import { NextRequest, NextResponse } from "next/server";
import { payroll } from "@/lib/hr-db";
import { notFound, requireHr } from "@/lib/hr-api";

const cell = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };

/** ?kind=bank → bank transfer sheet (name, account, IFSC, amount) · ?kind=statutory → PF / ESI / PT per person. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const run = payroll.get((await params).id);
  if (!run) return notFound();
  const slips = payroll.slips(run.id);
  const kind = req.nextUrl.searchParams.get("kind") === "statutory" ? "statutory" : "bank";
  const amt = (p: number) => (p / 100).toFixed(2);
  const pick = (lines: { name: string; amount: number }[], n: string) => lines.filter((l) => l.name === n).reduce((t, l) => t + l.amount, 0);
  const rows = kind === "bank"
    ? [["Name", "Employee code", "Bank", "Account number", "IFSC", "Pay by", "Amount"], ...slips.map((s) => [s.data.name, s.data.code, s.data.bankName, s.data.bankAccount, s.data.ifsc, s.data.payMode, amt(s.net)])]
    : [["Name", "Employee code", "UAN", "ESIC number", "Paid days", "Gross", "Basic", "PF (employee)", "PF (employer)", "ESI (employee)", "ESI (employer)", "Professional tax", "TDS"],
       ...slips.map((s) => [s.data.name, s.data.code, s.data.uan, s.data.esicNo, s.data.paidDays, amt(s.data.gross), amt(pick(s.data.earnings, "Basic")),
         amt(pick(s.data.deductions, "PF")), amt(pick(s.data.employer, "Employer PF")), amt(pick(s.data.deductions, "ESI")), amt(pick(s.data.employer, "Employer ESI")),
         amt(pick(s.data.deductions, "Professional tax")), amt(pick(s.data.deductions, "TDS"))])];
  const csv = rows.map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse("\ufeff" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="salary-${kind}-${run.month}.csv"`, "Cache-Control": "private, no-store" } });
}
