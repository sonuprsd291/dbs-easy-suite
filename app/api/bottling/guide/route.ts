import { NextRequest, NextResponse, connection } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { vendors } from "@/lib/accounts-db";
import { bd, brands, plants } from "@/lib/packs/bottling/db";
import { requirePlant } from "@/lib/packs/bottling/access";
import type { GuideFact } from "@/lib/packs/bottling/guide";

const key = (userId: string) => `bottling.guide.${userId}`;
const ticksOf = (userId: string): string[] => { try { const v = JSON.parse(db.settings.get(key(userId)) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };

/** Getting started: what is already done (ticks itself) and what this person ticked */
export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const g = bd(), me = a.user.id;
  const n = (sql: string, ...p: unknown[]) => ((g.prepare(sql).get(...p) as { c: number }).c > 0);
  const inScope = a.scope.length ? ` AND locationId IN (${a.scope.map(() => "?").join(",")})` : "";
  const any = (t: string, extra = "", ...p: unknown[]) => n(`SELECT COUNT(*) c FROM ${t} WHERE 1=1${extra}${inScope}`, ...p, ...a.scope);
  const facts: Record<GuideFact, boolean> = {
    plants: plants.list().length > 0,
    lists: !!(db.settings.get("bottling.sizes") || db.settings.get("bottling.perBoxes") || db.settings.get("bottling.plantRules")),
    brands: brands.list(true).length > 0,
    suppliers: vendors.list().some((v) => !v.archived),
    team: db.user.findAll().some((u) => u.active && u.role !== "admin" && !!toPublicUser(u).appRoles?.inventory),
    reorder: (() => { try { return n("SELECT COUNT(*) c FROM InvoiceProduct i JOIN BtlMaterial m ON m.itemId = i.id WHERE i.reorderLevel > 0"); } catch { return false; } })(),
    grn: any("BtlGrn", " AND status = 'done'"), myGrn: any("BtlGrn", " AND status = 'done' AND createdBy = ?", me),
    order: any("BtlOrder"), myOrder: any("BtlOrder", " AND createdBy = ?", me),
    run: any("BtlRun"), myRun: any("BtlRun", " AND createdBy = ?", me),
    approved: any("BtlRun", " AND status = 'approved'"),
    dispatch: any("BtlDispatch", " AND status = 'done'"), myDispatch: any("BtlDispatch", " AND status = 'done' AND createdBy = ?", me),
  };
  return NextResponse.json({ facts, ticks: ticksOf(me) }, { headers: { "Cache-Control": "private, no-store" } });
}

/** { id, done } — tick or untick a step for yourself */
export async function POST(req: NextRequest) {
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; done?: unknown };
  if (typeof b.id !== "string" || !/^[a-z0-9:-]{1,40}$/.test(b.id)) return NextResponse.json({ error: "Which step?" }, { status: 400 });
  const set = new Set(ticksOf(a.user.id));
  if (b.done) set.add(b.id); else set.delete(b.id);
  db.settings.set(key(a.user.id), JSON.stringify([...set].slice(0, 200)));
  return NextResponse.json({ ticks: [...set] });
}
