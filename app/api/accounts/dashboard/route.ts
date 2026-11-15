import { NextRequest, NextResponse, connection } from "next/server";
import { requireAccounts } from "@/lib/accounts-api";
import { dashboard } from "@/lib/accounts-reports";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  return NextResponse.json(dashboard());
}
