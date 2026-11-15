import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { recurring, type RecurringInput } from "@/lib/invoice-recurring";
import { cleanRecurring, requireRecurringUser } from "@/lib/invoice-recurring-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireRecurringUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ recurring: recurring.list() });
}

export async function POST(req: NextRequest) {
  const auth = requireRecurringUser(req);
  if ("error" in auth) return auth.error;
  const v = cleanRecurring(await req.json().catch(() => ({})), auth.user.id);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const r = recurring.create(v.value as RecurringInput, auth.user.id);
  audit(auth.user.id, "recurring.create", r.name);
  return NextResponse.json(r, { status: 201 });
}
