import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts, tryPost } from "@/lib/accounts-api";
import { journals, lockError } from "@/lib/accounts-db";
import { cleanJournal } from "@/lib/accounts-journal-input";

type Ctx = { params: Promise<{ id: string }> };
/** Entries made here (by hand, transfers, GST and TDS payments) can be changed; ones made from documents change with the document. */
const editable = (src: string | null) => !src || src.startsWith("gst:");

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const j = journals.get((await params).id);
  return j ? NextResponse.json({ ...j, editable: editable(j.src) && j.kind !== "gst" }) : bad("Not found", 404);
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const j = journals.get((await params).id);
  if (!j) return bad("Not found", 404);
  if (!editable(j.src) || j.kind === "gst") return bad("This entry comes from a document. Change the document instead.");
  const v = cleanJournal(await req.json().catch(() => ({})));
  if ("error" in v) return bad(v.error);
  const l = lockError(j.date, v.date);
  if (l) return bad(l);
  const r = tryPost(() => journals.updateManual(j.id, { date: v.date, kind: j.kind, narration: v.narration }, v.lines));
  if (r instanceof NextResponse) return r;
  audit(auth.user.id, "accounts.journal.update", j.number ?? j.id);
  return NextResponse.json(r);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const j = journals.get((await params).id);
  if (!j) return bad("Not found", 404);
  if (!editable(j.src)) return bad("This entry comes from a document. Delete or change the document instead.");
  const l = lockError(j.date);
  if (l) return bad(l);
  journals.remove(j.id);
  audit(auth.user.id, "accounts.journal.delete", j.number ?? j.id);
  return NextResponse.json({ ok: true });
}
