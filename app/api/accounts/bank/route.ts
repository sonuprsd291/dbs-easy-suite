import { NextRequest, NextResponse, connection } from "next/server";
import { requireAccounts } from "@/lib/accounts-api";
import { accountBalance, accounts } from "@/lib/accounts-db";
import { reconSummary } from "@/lib/accounts-bank";

/** Bank and cash accounts with balances and how much of each statement is matched. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const list = accounts.list().filter((a) => a.sub === "bank" || a.sub === "cash");
  return NextResponse.json({ accounts: list.map((a) => ({ ...a, balance: accountBalance(a.id), recon: reconSummary(a.id) })) });
}
