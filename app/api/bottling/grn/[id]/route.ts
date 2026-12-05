import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { changes, clientParties, diffOf, grnEdit, grnReverse, grns } from "@/lib/packs/bottling/db";
import { vendors } from "@/lib/accounts-db";
import { alertLow } from "@/lib/inventory-api";
import { materialIdFrom } from "@/lib/packs/bottling/simple";
import { backdateError, bad, can, inPlant, isDate, requirePlant } from "@/lib/packs/bottling/access";

type Ctx = { params: Promise<{ id: string }> };

/** Reverse a receipt (Plant Head): stock goes back down; both stay in the history */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const g = grns.get((await params).id);
  if (!g || !inPlant(a.scope, g.locationId)) return bad("Receipt not found", 404);
  if (!can(a.role, "approve")) return bad("Only the Plant Head reverses a receipt", 403);
  const e = grnReverse(g.id, a.user.id); if (e) return bad(e);
  audit(a.user.id, "bottling.grn.reverse", g.ref);
  return NextResponse.json({ ok: true });
}

/** Edit a receipt (Plant Head): same fields as a new one; stock is corrected by the difference */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const g = grns.get((await params).id);
  if (!g || !inPlant(a.scope, g.locationId)) return bad("Receipt not found", 404);
  if (!can(a.role, "approve")) return bad("Only the Plant Head edits a receipt", 403);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const party = typeof b.client === "string" ? clientParties().find((p) => p.toLowerCase() === (b.client as string).trim().toLowerCase()) : null;
  if (typeof b.client === "string" && !party) return bad("Choose the client");
  const v = party ? { id: `client:${party.toLowerCase()}`, name: party } : b.vendorId ? vendors.get(String(b.vendorId)) : { id: g.vendorId, name: g.vendorName };
  if (!v) return bad("Choose the supplier");
  const date = isDate(b.date) ? (b.date as string) : g.date;
  const back = backdateError(a.role, date); if (back) return bad(back);
  const raw = (Array.isArray(b.lines) ? b.lines : []).slice(0, 100) as Record<string, unknown>[];
  const ids: string[] = [];
  for (const l of raw) { const m = materialIdFrom({ ...(l ?? {}), locationId: g.locationId }); if (m && typeof m === "object") return bad(m.error); ids.push(m ?? String(l?.itemId ?? "")); }
  const lines = raw.map((l, i) => ({ itemId: ids[i], received: Number(l?.received ?? 0), rejected: Number(l?.rejected ?? 0), lot: typeof l?.lot === "string" ? l.lot : null }));
  if (lines.some((l) => !Number.isInteger(l.received) || !Number.isInteger(l.rejected) || l.received < 0 || l.rejected < 0)) return bad("Quantities must be whole numbers");
  const r = grnEdit(g.id, { date, vendorId: v.id, vendorName: v.name, invoiceNo: typeof b.invoiceNo === "string" ? b.invoiceNo : g.invoiceNo, lines }, a.user.id);
  if ("error" in r) return bad(r.error);
  const sum = (x: typeof g) => ({ ...x, items: x.lines.map((l) => `${l.name} ${l.received}${l.rejected ? ` (−${l.rejected} rejected)` : ""}${l.lot ? ` lot ${l.lot}` : ""}`).join("; ") });
  changes.add("grn", g.id, a.user.id, diffOf(sum(g), sum(r.grn), { date: "Date", vendorName: "Supplier", invoiceNo: "Invoice no.", items: "What arrived" }));
  audit(a.user.id, "bottling.grn.edit", g.ref); alertLow(r.low);
  return NextResponse.json({ grn: r.grn });
}
