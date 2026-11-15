import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, dateParam, requireAccounts, tryPost } from "@/lib/accounts-api";
import { accounts, acToday, fyRange, isDate, journals, lockError } from "@/lib/accounts-db";
import { gstSummary, recordGstPayment, tdsReport } from "@/lib/accounts-reports";

/** ?month=yyyy-mm for GST, plus TDS for ?from&to (defaults: this month, this financial year). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  const month = /^\d{4}-\d{2}$/.test(p.get("month") ?? "") ? p.get("month")! : acToday().slice(0, 7);
  const [fs, fe] = fyRange();
  return NextResponse.json({ gst: gstSummary(month), tds: tdsReport(dateParam(p.get("from"), fs), dateParam(p.get("to"), fe)) });
}

/**
 * { kind: "gst", month, accountId, date, reference } — post the month's GST set-off and payment.
 * { kind: "tds", accountId, amount, date, reference, section } — TDS deposited with the government.
 */
export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const acc = accounts.get(String(b.accountId ?? ""));
  if (!acc || !(acc.sub === "bank" || acc.sub === "cash")) return bad("Choose the bank account it was paid from");
  if (!isDate(b.date)) return bad("Enter the payment date");
  const l = lockError(b.date);
  if (l) return bad(l);
  const reference = typeof b.reference === "string" ? b.reference.trim().slice(0, 100) || null : null;
  if (b.kind === "gst") {
    if (!/^\d{4}-\d{2}$/.test(b.month ?? "")) return bad("Choose the month");
    const r = tryPost(() => recordGstPayment(b.month, acc.id, b.date, reference, auth.user.id));
    if (r instanceof NextResponse) return r;
    if (r) return bad(r);
    audit(auth.user.id, "accounts.gst.pay", b.month);
    return NextResponse.json({ ok: true });
  }
  if (b.kind === "tds") {
    const amount = Math.round(Number(b.amount));
    if (!Number.isFinite(amount) || amount <= 0) return bad("Enter the amount deposited");
    const section = typeof b.section === "string" ? b.section.slice(0, 12) : "";
    const r = tryPost(() => journals.createManual({ date: b.date, kind: "tds", narration: `TDS deposited${section ? ` (${section})` : ""}${reference ? ` · challan ${reference}` : ""}`, createdBy: auth.user.id }, [
      { accountId: accounts.sys("tds_pay").id, debit: amount }, { accountId: acc.id, credit: amount },
    ]));
    if (r instanceof NextResponse) return r;
    audit(auth.user.id, "accounts.tds.deposit", String(amount / 100));
    return NextResponse.json(r, { status: 201 });
  }
  return bad("Unknown payment");
}
