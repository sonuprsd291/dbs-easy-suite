import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { purchases } from "@/lib/inventory-purchase";
import { alertLow, bad, isDate, requireInventory, todayIso } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

/** Goods arrived: { date, locationId, note, lines: [{ lineId, qty }] }. Store staff can receive. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "record");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const date = isDate(b.date) ? b.date : todayIso();
  if (date > todayIso()) return bad("The date can't be in the future");
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 200).map((l: { lineId?: unknown; qty?: unknown; serials?: unknown; batchNo?: unknown; expiry?: unknown }) => ({
    lineId: String(l?.lineId ?? ""), qty: Number(l?.qty ?? 0),
    serials: Array.isArray(l?.serials) ? (l.serials as unknown[]).slice(0, 2000).map((x) => String(x).trim()).filter(Boolean) : undefined,
    batchNo: typeof l?.batchNo === "string" ? l.batchNo : null, expiry: typeof l?.expiry === "string" && isDate(l.expiry) ? l.expiry : null,
  }));
  if (lines.some((l) => !Number.isFinite(l.qty) || l.qty < 0)) return bad("Quantities must be 0 or more");
  const r = purchases.receive((await params).id, { date, locationId: String(b.locationId ?? ""), note: typeof b.note === "string" ? b.note.trim().slice(0, 300) || null : null, lines }, auth.user.id, { upToOrdered: true });
  if ("error" in r) return bad(r.error);
  audit(auth.user.id, "inventory.po.receive", `${r.po.ref} · #${r.number}`);
  alertLow(r.low);
  return NextResponse.json({ ok: true, number: r.number, status: r.po.status });
}
