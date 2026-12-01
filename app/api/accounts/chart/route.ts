import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, dateParam, requireAccounts } from "@/lib/accounts-api";
import { acSettings, acToday, accounts, lockError } from "@/lib/accounts-db";
import { trialBalance } from "@/lib/accounts-reports";

/** The chart with each account's balance (debit minus credit) on ?asOf. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const asOf = dateParam(req.nextUrl.searchParams.get("asOf"), acToday());
  const tb = new Map(trialBalance(asOf).rows.map((r) => [r.id, r.debit - r.credit]));
  return NextResponse.json({ asOf, accounts: accounts.list(true).map((a) => ({ ...a, balance: tb.get(a.id) ?? 0 })) });
}

export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const v = accounts.clean(await req.json().catch(() => ({})));
  if ("error" in v) return bad(v.error);
  if (accounts.list(true).some((a) => a.code === v.v.code)) return bad(`Code ${v.v.code} is already used`);
  if (v.v.openingBalance) { const l = lockError(acSettings().startDate); if (l) return bad(l); }
  const a = accounts.create(v.v);
  audit(auth.user.id, "accounts.account.create", a.name);
  return NextResponse.json(a, { status: 201 });
}
