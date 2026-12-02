import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { advances } from "@/lib/hr-db";
import { bad, notFound, paise, requireHr } from "@/lib/hr-api";

type Ctx = { params: Promise<{ id: string }> };

/** Change the monthly instalment, or close / reopen it. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const a = advances.get((await params).id);
  if (!a) return notFound();
  const b = await req.json().catch(() => ({}));
  const v: Parameters<typeof advances.update>[1] = {};
  if (b.monthlyCut !== undefined) { const c = paise(b.monthlyCut); if (!c || isNaN(c)) return bad("Enter how much to take back each month"); v.monthlyCut = c; }
  if (b.status !== undefined) v.status = b.status === "closed" ? "closed" : "open";
  if (b.note !== undefined) v.note = typeof b.note === "string" ? b.note.slice(0, 200) || null : null;
  audit(auth.user.id, "hr.advance.update", a.id);
  return NextResponse.json({ advance: advances.update(a.id, v) });
}

/** Delete one given by mistake (only before any of it was taken back). */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const a = advances.get((await params).id);
  if (!a) return notFound();
  if (a.recovered) return bad("Part of it was already taken back from salary; close it instead");
  advances.remove(a.id);
  audit(auth.user.id, "hr.advance.delete", a.id);
  return NextResponse.json({ ok: true });
}
