import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts, tryPost } from "@/lib/accounts-api";
import { bills, cleanBill, lockError } from "@/lib/accounts-db";

/** Expenses and bills: ?kind&status&vendorId&from&to&q. Staff see only the expenses they added. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  const staff = auth.role === "staff";
  const LIMIT = 500;
  const rows = bills.list({
    kind: staff ? "expense" : p.get("kind") || undefined, status: p.get("status") || undefined, vendorId: p.get("vendorId") || undefined,
    from: p.get("from") || undefined, to: p.get("to") || undefined, q: p.get("q") || undefined, createdBy: staff ? auth.user.id : undefined, limit: LIMIT + 1,
  });
  return NextResponse.json({ bills: rows.slice(0, LIMIT), more: rows.length > LIMIT });
}

export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  if (auth.role === "viewer") return bad("You have view-only access to Accounts", 403);
  if (auth.role === "staff" && body.kind === "bill") return bad("Only an accountant can add vendor bills", 403);
  const v = cleanBill(body, auth.role);
  if ("error" in v) return bad(v.error);
  const l = lockError(v.v.date);
  if (l) return bad(l);
  const r = tryPost(() => bills.create(v.v, auth.user.id));
  if (r instanceof NextResponse) return r;
  audit(auth.user.id, `accounts.${r.kind}.create`, `${r.number} · ${r.vendorName}`);
  return NextResponse.json(r, { status: 201 });
}
