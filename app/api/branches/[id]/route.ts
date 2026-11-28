import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { deleteBranch, getBranch } from "@/lib/branches";

/** Delete a branch. Its leads stay, without a branch (owners unchanged). */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = getBranch((await params).id);
  if (!b) return NextResponse.json({ error: "Branch not found" }, { status: 404 });
  deleteBranch(b.id);
  audit(auth.user.id, "branch.delete", b.name);
  return NextResponse.json({ ok: true });
}
