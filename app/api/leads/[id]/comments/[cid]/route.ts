import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { visibleLead, isBranchManager } from "@/lib/access";
import { requireUser } from "@/lib/auth";

/** Authors can delete their own comments; admins can delete any. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string; cid: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (isBranchManager(auth.user)) return NextResponse.json({ error: "Only an admin can delete this" }, { status: 403 });
  const { id, cid } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const note = db.leadNote.findById(cid);
  if (!note || note.leadId !== id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (note.kind === "system") return NextResponse.json({ error: "Activity entries can't be deleted" }, { status: 400 });
  if (note.userId !== auth.user.id && auth.user.role !== "admin") {
    return NextResponse.json({ error: "You can only delete your own comments" }, { status: 403 });
  }
  db.leadNote.remove(cid);
  return NextResponse.json({ ok: true });
}
