import { NextRequest, NextResponse, connection } from "next/server";
import { dispatches, grns, istToday, orders, products, runMaths, runs } from "@/lib/packs/bottling/db";
import { clientStatement, reconciliation, traceBatch, trackerRow, wastageReport } from "@/lib/packs/bottling/reports";
import { bad, isDate, requirePlant } from "@/lib/packs/bottling/access";

/** ?type=production|wastage|reconciliation|client|orders|dispatch|grn|trace &plant &from &to &batch */
export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const sp = req.nextUrl.searchParams;
  const to = isDate(sp.get("to")) ? sp.get("to")! : istToday();
  const from = isDate(sp.get("from")) ? sp.get("from")! : to.slice(0, 8) + "01";
  const plant = sp.get("plant") || null;
  const ok = (loc: string) => (!a.scope.length || a.scope.includes(loc)) && (!plant || loc === plant);
  switch (sp.get("type")) {
    case "production": return NextResponse.json({ rows: runs.list({ status: "approved", from, to }).filter((r) => ok(r.locationId)).map((r) => { const p = products.get(r.productId); return { ...r, product: p?.name ?? "", maths: runMaths(r, p?.perBox ?? 1) }; }).filter((r) => a.role !== "supervisor" || r.createdBy === a.user.id) });
    case "wastage": return NextResponse.json(wastageReport(a.scope, plant, from, to));
    case "reconciliation": return NextResponse.json({ rows: reconciliation(a.scope, plant, from, to) });
    case "client": return NextResponse.json({ rows: clientStatement(a.scope, plant, from, to, sp.get("party")) });
    case "orders": return NextResponse.json({ rows: orders.list({ locationIds: a.scope }).filter((o) => ok(o.locationId) && o.date <= to && (o.date >= from || !["closed", "cancelled"].includes(o.status))).map(trackerRow) });
    case "dispatch": return NextResponse.json({ rows: dispatches.list({ from, to }).filter((x) => ok(x.locationId)).map((x) => ({ ...x, product: products.get(x.productId)?.name ?? "", order: x.orderId ? orders.get(x.orderId)?.ref : null, party: x.orderId ? orders.get(x.orderId)?.party : null })) });
    case "grn": return NextResponse.json({ rows: grns.list({ from, to }).filter((x) => ok(x.locationId)) });
    case "trace": { const t = traceBatch(sp.get("batch") ?? ""); return t ? NextResponse.json(t) : bad("No production run has that batch number", 404); }
  }
  return bad("Unknown report");
}
