import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { accountBalance, accounts, lockError, acSettings } from "@/lib/accounts-db";

type Ctx = { params: Promise<{ id: string }> };

/** Edit an account, or { archived: true|false }. System accounts keep their type and can't be archived. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const cur = accounts.get((await params).id);
  if (!cur) return bad("Not found", 404);
  const b = await req.json().catch(() => ({}));
  if (typeof b.archived === "boolean" && Object.keys(b).length === 1) {
    if (cur.sysKey) return bad("The books use this account, so it can't be archived");
    if (b.archived && accountBalance(cur.id) !== 0) return bad("Bring the balance to zero before archiving this account");
    accounts.setArchived(cur.id, b.archived);
    return NextResponse.json(accounts.get(cur.id));
  }
  const v = accounts.clean(b, cur);
  if ("error" in v) return bad(v.error);
  if (accounts.list(true).some((a) => a.code === v.v.code && a.id !== cur.id)) return bad(`Code ${v.v.code} is already used`);
  if (v.v.openingBalance !== cur.openingBalance) { const l = lockError(acSettings().startDate); if (l) return bad(l); }
  if (v.v.type !== cur.type && accounts.used(cur.id)) return bad("This account has entries, so its type can't change. Make a new account instead.");
  const a = accounts.update(cur.id, v.v);
  audit(auth.user.id, "accounts.account.update", cur.name);
  return NextResponse.json(a);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const cur = accounts.get((await params).id);
  if (!cur) return bad("Not found", 404);
  if (cur.sysKey) return bad("The books use this account, so it can't be deleted");
  if (accounts.used(cur.id)) return bad("This account has entries. Archive it instead.");
  if (cur.openingBalance) { const l = lockError(acSettings().startDate); if (l) return bad(l); }
  accounts.remove(cur.id);
  audit(auth.user.id, "accounts.account.delete", cur.name);
  return NextResponse.json({ ok: true });
}
