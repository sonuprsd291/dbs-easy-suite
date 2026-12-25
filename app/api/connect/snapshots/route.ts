import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { listSnapshots, restoreSnapshot, saveSnapshot } from "@/lib/connect-snapshots";

/** Saved copies of the connection settings and tokens (no values are returned) */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(listSnapshots(), { headers: { "Cache-Control": "private, no-store" } });
}

/** { save: true } → save one now; { restore: id } → put those settings back */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { save?: boolean; restore?: string };
  try {
    if (b.save) {
      const s = saveSnapshot("Saved by hand");
      audit(auth.user.id, "connections.snapshot", s.id);
      return NextResponse.json(s);
    }
    if (typeof b.restore === "string") {
      const r = restoreSnapshot(b.restore);
      audit(auth.user.id, "connections.restore", `${b.restore}: ${r.restored} restored, ${r.removed} removed`);
      return NextResponse.json(r);
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not do that" }, { status: 400 });
  }
  return NextResponse.json({ error: "Bad request" }, { status: 400 });
}
