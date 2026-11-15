import { NextRequest, NextResponse, connection } from "next/server";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { accountBalance, accounts } from "@/lib/accounts-db";
import { lines, reconSummary } from "@/lib/accounts-bank";

type Ctx = { params: Promise<{ id: string }> };

/** One bank/cash account: balance and imported statement lines (?status=new|matched|ignored). */
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const a = accounts.get((await params).id);
  if (!a || !(a.sub === "bank" || a.sub === "cash")) return bad("Not found", 404);
  const st = req.nextUrl.searchParams.get("status");
  return NextResponse.json({ account: a, balance: accountBalance(a.id), recon: reconSummary(a.id), lines: lines(a.id, st && ["new", "matched", "ignored"].includes(st) ? st : undefined) });
}
