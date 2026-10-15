import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

/** Body: { ids: string[] } — every stage id in the new order. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const existing = db.stage.findMany().map((s) => s.id);
  const ids: unknown = body.ids;
  if (!Array.isArray(ids) || ids.length !== existing.length || !existing.every((id) => ids.includes(id))) {
    return NextResponse.json({ error: "ids must list every stage exactly once" }, { status: 400 });
  }
  db.stage.reorder(ids as string[]);
  return NextResponse.json({ ok: true });
}
