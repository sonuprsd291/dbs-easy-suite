import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { acSettings, saveAcSettings } from "@/lib/accounts-db";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  return NextResponse.json(acSettings());
}

/** { startDate, lockDate, depositAccountId } */
export async function PUT(req: NextRequest) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const err = saveAcSettings({ startDate: b.startDate, lockDate: b.lockDate, depositAccountId: b.depositAccountId });
  if (err) return bad(err);
  audit(auth.user.id, "accounts.settings", JSON.stringify(b).slice(0, 200));
  return NextResponse.json(acSettings());
}
