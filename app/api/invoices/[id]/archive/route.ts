import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, invoiceRole, logOnLead } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { archiveBlock, getInvoice, setArchived } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };

/** { archived: true | false } — hide a finished document from the lists, or bring it back. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  if (invoiceRole(auth.user) === "viewer") return NextResponse.json({ error: "Viewers can't change documents" }, { status: 403 });
  const { id } = await params;
  const cur = getInvoice(id);
  if (!cur || !canSeeInvoice(auth.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const on = (await req.json().catch(() => ({}))).archived !== false;
  if (on) { const why = archiveBlock(cur); if (why) return NextResponse.json({ error: why }, { status: 400 }); }
  setArchived(id, on);
  audit(auth.user.id, `${cur.type}.${on ? "archive" : "unarchive"}`, cur.number);
  logOnLead(cur, auth.user.id, on ? "archived" : "unarchived");
  return NextResponse.json(getInvoice(id));
}
