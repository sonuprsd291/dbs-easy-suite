import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { vendors } from "@/lib/accounts-db";
import { alertLow } from "@/lib/inventory-api";
import { clientParties, grns } from "@/lib/packs/bottling/db";
import { plantFiles } from "@/lib/packs/bottling/files";
import { backdateError, bad, inPlant, isDate, requirePlant } from "@/lib/packs/bottling/access";
import db from "@/lib/db";
import { materialIdFrom } from "@/lib/packs/bottling/simple";

export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req, undefined, "grn");
  if ("error" in a) return a.error;
  const sp = req.nextUrl.searchParams;
  if (sp.get("check")) return NextResponse.json({ duplicate: grns.duplicate(sp.get("vendorId") ?? "", sp.get("check") ?? "") });
  const names = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  const photos = plantFiles.byRefs("grn");
  return NextResponse.json({ grns: grns.list({ locationIds: a.scope, from: isDate(sp.get("from")) ? sp.get("from")! : undefined, to: isDate(sp.get("to")) ? sp.get("to")! : undefined }).map((g) => ({ ...g, fromClient: g.vendorId.startsWith("client:"), by: names.get(g.createdBy ?? "") ?? null, photos: (photos.get(g.id) ?? []).map((f) => ({ id: f.id, kind: f.kind })) })) });
}

/** { date, locationId, vendorId | client (a party: their own material), invoiceNo (or the client's challan no.), poId, lines: [{ itemId, received, rejected, lot, poLineId }] }. "Received by" = who's signed in. */
export async function POST(req: NextRequest) {
  const a = requirePlant(req, "grn");
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const loc = String(b.locationId ?? "");
  if (!loc || !inPlant(a.scope, loc)) return bad("Choose your plant");
  const party = typeof b.client === "string" ? clientParties().find((p) => p.toLowerCase() === (b.client as string).trim().toLowerCase()) : null;
  if (typeof b.client === "string" && !party) return bad("Choose the client");
  const v = party ? { id: `client:${party.toLowerCase()}`, name: party } : vendors.get(String(b.vendorId ?? ""));
  if (!v) return bad("Choose the supplier");
  const date = isDate(b.date) ? (b.date as string) : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const back = backdateError(a.role, date); if (back) return bad(back);
  const raw = (Array.isArray(b.lines) ? b.lines : []).slice(0, 100) as Record<string, unknown>[];
  const ids: string[] = [];
  for (const l of raw) { const m = materialIdFrom({ ...(l ?? {}), locationId: loc }); if (m && typeof m === "object") return bad(m.error); ids.push(m ?? String(l?.itemId ?? "")); }
  const lines = raw.map((l, i) => ({
    itemId: ids[i], received: Number(l?.received ?? 0), rejected: Number(l?.rejected ?? 0), lot: typeof l?.lot === "string" ? l.lot : null, poLineId: typeof l?.poLineId === "string" ? l.poLineId : null }));
  if (lines.some((l) => !Number.isInteger(l.received) || !Number.isInteger(l.rejected) || l.received < 0 || l.rejected < 0)) return bad("Quantities must be whole numbers");
  const r = grns.create({ date, locationId: loc, vendorId: v.id, vendorName: v.name, invoiceNo: typeof b.invoiceNo === "string" ? b.invoiceNo : "", poId: typeof b.poId === "string" && b.poId ? b.poId : null,
    photoId: null, lines }, a.user.id);
  if ("error" in r) return bad(r.error);
  audit(a.user.id, "bottling.grn", `${r.grn.ref} · ${v.name} · ${r.grn.invoiceNo}`);
  alertLow(r.low);
  return NextResponse.json({ grn: r.grn }, { status: 201 });
}
