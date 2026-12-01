import { NextRequest, NextResponse, connection } from "next/server";
import { bad, requireAccounts, safeMessage } from "@/lib/accounts-api";
import { acDb, bills } from "@/lib/accounts-db";
import { actOnLine, candidates, getLine, type LineAction } from "@/lib/accounts-bank";

type Ctx = { params: Promise<{ lineId: string }> };

/** A statement line with entries it could match, and open invoices / bills of about the same amount. */
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const l = getLine((await params).lineId);
  if (!l) return bad("Not found", 404);
  const amt = Math.abs(l.amount);
  let invoices: { id: string; number: string; customerName: string; due: number; issueDate: string }[] = [];
  if (l.amount > 0) {
    try {
      invoices = acDb().prepare(`SELECT id, number, customerName, total - paid AS due, issueDate FROM Invoice WHERE type = 'invoice' AND status IN ('sent','partial')
        ORDER BY ABS((total - paid) - ?) , issueDate DESC LIMIT 30`).all(amt) as typeof invoices;
    } catch { /* Invoicing not used */ }
  }
  const openBills = l.amount < 0 ? bills.list({ status: "unpaid", limit: 2000 }).sort((a, b) => Math.abs(a.due - amt) - Math.abs(b.due - amt)).slice(0, 30)
    .map((b) => ({ id: b.id, number: b.number, vendorName: b.vendorName, due: b.due, date: b.date, tds: Math.round((b.taxable * b.tdsRate) / 100) })) : [];
  return NextResponse.json({ line: l, candidates: candidates(l.id), invoices, bills: openBills });
}

/** { action: match|unmatch|ignore|unignore|create|invoice|bill, … } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => ({}))) as LineAction;
  try {
    const err = await actOnLine((await params).lineId, body, auth.user.id);
    if (err) return bad(err);
  } catch (e) { return bad(safeMessage(e, "Couldn't do that. Try again.")); }
  return NextResponse.json({ line: getLine((await params).lineId) });
}
