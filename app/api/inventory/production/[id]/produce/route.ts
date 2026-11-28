import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { workOrders } from "@/lib/inventory-production";
import { alertLow, bad, isDate, requireMaking, todayIso } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

/** Made some: { qty, date, batchNo, expiry, note }. Store staff can record it. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireMaking(req, "record");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const date = isDate(b.date) ? b.date : todayIso();
  if (date > todayIso()) return bad("The date can't be in the future");
  const r = workOrders.produce((await params).id, { qty: Number(b.qty), date, batchNo: typeof b.batchNo === "string" ? b.batchNo : null, expiry: isDate(b.expiry) ? b.expiry : null, note: typeof b.note === "string" ? b.note.trim().slice(0, 300) : null }, auth.user.id);
  if ("error" in r) return bad(r.error);
  audit(auth.user.id, "inventory.wo.produce", `${r.wo.ref} · ${Number(b.qty)}`);
  alertLow(r.low);
  return NextResponse.json({ ok: true, status: r.wo.status, produced: r.wo.produced });
}
