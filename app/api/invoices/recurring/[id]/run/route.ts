import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { makeInvoice, recurring } from "@/lib/invoice-recurring";
import { requireRecurringUser } from "@/lib/invoice-recurring-api";

type Ctx = { params: Promise<{ id: string }> };

/** Make the next invoice now, instead of waiting for its date (the schedule then moves on). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireRecurringUser(req);
  if ("error" in auth) return auth.error;
  const r = recurring.get((await params).id);
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!r.active) return NextResponse.json({ error: "This schedule is paused or finished" }, { status: 400 });
  // It's for the next date on the schedule; the schedule then moves past it
  const out = await makeInvoice(r, r.nextDate, { advanceSchedule: true });
  audit(auth.user.id, "recurring.run", `${r.name} → ${out.invoice.number}`);
  return NextResponse.json({ invoice: { id: out.invoice.id, number: out.invoice.number }, results: out.results, failed: out.failed });
}
