import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { undoImport } from "@/lib/migrate/apply";

/** Undo an import. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const err = undoImport(id);
  if (err) return bad(err);
  audit(auth.user.id, "accounts.import.undo", id);
  return NextResponse.json({ ok: true });
}
