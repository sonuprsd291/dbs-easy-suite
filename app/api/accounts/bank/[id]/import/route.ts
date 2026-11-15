import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { accounts } from "@/lib/accounts-db";
import { importStatement } from "@/lib/accounts-bank";

type Ctx = { params: Promise<{ id: string }> };

/** Upload a bank statement CSV (multipart "file", or { text }). Lines already imported are skipped. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireAccounts(req, "write");
  if ("error" in auth) return auth.error;
  const a = accounts.get((await params).id);
  if (!a || !(a.sub === "bank" || a.sub === "cash")) return bad("Not found", 404);
  let text = "";
  if ((req.headers.get("content-type") ?? "").includes("multipart")) {
    const f = (await req.formData().catch(() => null))?.get("file");
    if (!f || typeof f === "string") return bad("Choose the statement file");
    if (f.size > 5 * 1024 * 1024) return bad("The file is too big (5 MB at most)");
    if (/\.(xlsx?|pdf)$/i.test(f.name)) return bad("Save the statement as CSV first (in Excel: File → Save as → CSV), then upload that");
    text = await f.text();
  } else text = String((await req.json().catch(() => ({}))).text ?? "");
  if (!text.trim()) return bad("The file is empty");
  const r = importStatement(a.id, text);
  if ("error" in r) return bad(r.error);
  audit(auth.user.id, "accounts.bank.import", `${a.name}: ${r.added} lines`);
  return NextResponse.json(r);
}
