import { NextRequest, NextResponse, connection } from "next/server";
import { bad, dateParam, requireAccounts } from "@/lib/accounts-api";
import { acToday, fyRange } from "@/lib/accounts-db";
import { ledger } from "@/lib/accounts-reports";

/** Account statement: ?accountId&from&to&party */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  const [fyStart] = fyRange();
  const r = ledger(p.get("accountId") ?? "", dateParam(p.get("from"), fyStart), dateParam(p.get("to"), acToday()), p.get("party") || undefined);
  return r ? NextResponse.json(r) : bad("Account not found", 404);
}
