import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts, tryPost } from "@/lib/accounts-api";
import { accounts, isDate, lockError } from "@/lib/accounts-db";
import { transfer } from "@/lib/accounts-bank";

/** Move money between own accounts: { fromId, toId, amount, date, narration } */
export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const from = accounts.get(String(b.fromId ?? "")), to = accounts.get(String(b.toId ?? ""));
  const money = (a: typeof from) => !!a && (a.sub === "bank" || a.sub === "cash");
  if (!money(from) || !money(to) || from!.id === to!.id) return bad("Choose two different bank or cash accounts");
  const amount = Math.round(Number(b.amount));
  if (!Number.isFinite(amount) || amount <= 0) return bad("Enter the amount");
  if (!isDate(b.date)) return bad("Enter the date");
  const l = lockError(b.date);
  if (l) return bad(l);
  const r = tryPost(() => transfer(from!.id, to!.id, amount, b.date, typeof b.narration === "string" ? b.narration.trim().slice(0, 300) : null, auth.user.id));
  if (r instanceof NextResponse) return r;
  audit(auth.user.id, "accounts.transfer", `${from!.name} → ${to!.name} · ${amount / 100}`);
  return NextResponse.json(r, { status: 201 });
}
