import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts, tryPost } from "@/lib/accounts-api";
import { journals, lockError } from "@/lib/accounts-db";
import { cleanJournal } from "@/lib/accounts-journal-input";

/** Day book: ?from&to&kind&q&offset */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  return NextResponse.json(journals.list({ from: p.get("from") || undefined, to: p.get("to") || undefined, kind: p.get("kind") || undefined, q: p.get("q") || undefined, offset: Number(p.get("offset")) || 0, limit: 100 }));
}

/** A journal entry by hand: { date, narration, lines: [{ accountId, debit, credit, memo }] } */
export async function POST(req: NextRequest) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const v = cleanJournal(await req.json().catch(() => ({})));
  if ("error" in v) return bad(v.error);
  const l = lockError(v.date);
  if (l) return bad(l);
  const r = tryPost(() => journals.createManual({ date: v.date, kind: "manual", narration: v.narration, createdBy: auth.user.id }, v.lines));
  if (r instanceof NextResponse) return r;
  audit(auth.user.id, "accounts.journal.create", r.number ?? r.id);
  return NextResponse.json(r, { status: 201 });
}
