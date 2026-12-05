import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { advances, staff } from "@/lib/hr-db";
import { bad, isDate, paise, requireHr } from "@/lib/hr-api";

/** Give an advance or loan: { employeeId, kind, amount, monthlyCut, givenOn, note } (rupees). */
export async function POST(req: NextRequest) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const e = typeof b.employeeId === "string" ? staff.get(b.employeeId) : null;
  if (!e) return bad("Pick someone");
  const amount = paise(b.amount), cut = paise(b.monthlyCut || b.amount);
  if (!amount || isNaN(amount)) return bad("Enter the amount");
  if (!cut || isNaN(cut)) return bad("Enter how much to take back each month");
  const a = advances.create({ employeeId: e.id, kind: b.kind === "loan" ? "loan" : "advance", amount, monthlyCut: Math.min(cut, amount), givenOn: isDate(b.givenOn) ? b.givenOn : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), note: typeof b.note === "string" ? b.note.slice(0, 200) || null : null });
  audit(auth.user.id, "hr.advance.create", `${e.name} ₹${amount / 100}`);
  return NextResponse.json({ advance: a });
}
