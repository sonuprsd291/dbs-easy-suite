import { NextRequest, NextResponse, connection } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notifications";
import { userHasApp } from "@/lib/apps";
import { alertLow } from "@/lib/inventory-api";
import { loosePrevFor, products, runMaths, runs } from "@/lib/packs/bottling/db";
import { backdateError, bad, can, inPlant, isDate, plantRole, requirePlant } from "@/lib/packs/bottling/access";
import { checkWastage } from "@/lib/packs/bottling/alerts";
import { cleanRun } from "@/lib/packs/bottling/runs-api";
import { plantSettings, rulesFor } from "@/lib/packs/bottling/db";

export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req, undefined, "runs");
  if ("error" in a) return a.error;
  const sp = req.nextUrl.searchParams;
  if (sp.get("prefill")) return NextResponse.json({ loosePrev: loosePrevFor(sp.get("productId") ?? "", sp.get("locationId") ?? "") });
  const names = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  const list = runs.list({ status: sp.get("status") || undefined, from: isDate(sp.get("from")) ? sp.get("from")! : undefined, to: isDate(sp.get("to")) ? sp.get("to")! : undefined, locationIds: a.scope });
  return NextResponse.json({ runs: list.map((r) => { const p = products.get(r.productId); return { ...r, product: p?.name ?? "", perBox: p?.perBox ?? 1, maths: runMaths(r, p?.perBox ?? 1), by: names.get(r.createdBy ?? "") ?? null, approver: names.get(r.approvedBy ?? "") ?? null }; }) });
}

export async function POST(req: NextRequest) {
  const a = requirePlant(req, "run");
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const loc = String(b.locationId ?? "");
  if (!loc || !inPlant(a.scope, loc)) return bad("Choose your plant");
  const c = cleanRun(b, loc);
  if ("error" in c) return bad(c.error!);
  const back = backdateError(a.role, c.v!.date);
  if (back) return bad(back);
  const r = runs.create({ ...c.v!, locationId: loc, createdBy: a.user.id });
  audit(a.user.id, "bottling.run.create", `#${r.number} · ${r.batchNo}`);
  if (b.approve && can(a.role, "approve")) {
    const x = runs.approve(r.id, a.user.id);
    if ("error" in x) return NextResponse.json({ run: r, error: x.error }, { status: 201 });
    alertLow(x.low); checkWastage(r.id, rulesFor(r.locationId).wasteAlertPct);
    return NextResponse.json({ run: x.run }, { status: 201 });
  }
  const st = plantSettings(), t = st.terms;
  const to = db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "inventory") && (st.qc ? ["qc", "head", "owner"] : ["head", "owner"]).includes(plantRole(u)) && u.id !== a.user.id).map((u) => u.id);
  void notify(to, { kind: "stock", title: st.qc ? `Quality check batch ${r.batchNo}` : `Approve production run #${r.number}`, body: `${c.product!.name} · ${r.filled} ${t.units}, ${r.boxes} ${t.packs} · ${a.user.name}`, url: `/inventory/plant/production?run=${r.id}` });
  return NextResponse.json({ run: r }, { status: 201 });
}
