import { invoiceExtras } from "@/lib/packs/hooks";
import { NextRequest, NextResponse } from "next/server";
import { visibleLead } from "@/lib/access";
import { syncCustomer } from "@/lib/invoice-customers";
import { requireInvoiceUser, canSeeInvoice, parseInvoiceBody, logOnLead } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { deleteBlock, getInvoice, numberTaken, removeInvoice, updateInvoice } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const inv = getInvoice((await params).id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ...inv, extras: invoiceExtras(inv) });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const cur = getInvoice(id);
  if (!cur || !canSeeInvoice(auth.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const parsed = parseInvoiceBody(body, cur.type);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = { ...parsed.input, type: cur.type };
  if (input.leadId && input.leadId !== cur.leadId && !visibleLead(auth.user, input.leadId)) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }
  if (input.number && input.number !== cur.number && numberTaken(cur.type, input.number, id)) return NextResponse.json({ error: `${input.number} is already used by another ${cur.type}.` }, { status: 409 });
  if (cur.status === "draft") {
    try { Object.assign(input, syncCustomer({ ...input, customerKind: body.customerKind === "business" || body.customerKind === "person" ? body.customerKind : undefined }, auth.user)); } catch (e) {
      input.contactId = null;
      input.companyId = null;
      console.warn("[invoice-customer]", e);
    }
  }
  const updated = updateInvoice(id, input);
  audit(auth.user.id, `${cur.type}.update`, cur.number);
  logOnLead(cur, auth.user.id, "edited");
  return NextResponse.json(updated);
}

/** Drafts can be deleted by anyone who can see them; issued documents only by an admin (and never with payments). */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const cur = getInvoice(id);
  if (!cur || !canSeeInvoice(auth.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const why = deleteBlock(cur, auth.user.role === "admin");
  if (why) return NextResponse.json({ error: why }, { status: cur.status !== "draft" && auth.user.role !== "admin" ? 403 : 400 });
  removeInvoice(id);
  audit(auth.user.id, `${cur.type}.delete`, cur.number);
  logOnLead(cur, auth.user.id, `deleted (${cur.status})`);
  return NextResponse.json({ ok: true });
}
