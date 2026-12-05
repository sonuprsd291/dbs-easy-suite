import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { changes } from "@/lib/packs/bottling/db";
import { bad, requirePlant } from "@/lib/packs/bottling/access";

const TYPES = ["grn", "run", "dispatch", "order"];

/** ?type=grn|run|dispatch|order &id — who changed what on an entry (Admin only). Without id: how many edits per entry. */
export async function GET(req: NextRequest) {
  await connection();
  const a = requirePlant(req);
  if ("error" in a) return a.error;
  if (a.role !== "owner") return bad("Only the admin sees the change history", 403);
  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") ?? "";
  if (!TYPES.includes(type)) return bad("Unknown entry");
  const id = sp.get("id");
  if (!id) return NextResponse.json({ counts: Object.fromEntries(changes.counts(type)) });
  const names = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  return NextResponse.json({ changes: changes.list(type, id).map((c) => ({ ...c, by: names.get(c.userId ?? "") ?? "Someone" })) });
}
