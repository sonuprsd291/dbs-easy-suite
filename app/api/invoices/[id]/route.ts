import { NextRequest, NextResponse } from "next/server";
import { syncCustomer } from "@/lib/invoice-customers";
import { requireInvoiceUser, canSeeInvoice, parseInvoiceBody } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { getInvoice, removeInvoice, updateInvoice } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const inv = getInvoice((await params).id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(inv);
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
  if (cur.status === "draft") {
    try { Object.assign(input, syncCustomer({ ...input, customerKind: body.customerKind === "business" || body.customerKind === "person" ? body.customerKind : undefined }, auth.user.id)); } catch (e) { console.warn("[invoice-customer]", e); }
  }
  const updated = updateInvoice(id, input);
  audit(auth.user.id, `${cur.type}.update`, cur.number);
  return NextResponse.json(updated);
}

/** Drafts can be deleted by anyone who can see them; issued documents only by an admin (and never with payments). */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const cur = getInvoice(id);
  if (!cur || !canSeeInvoice(auth.user, cur)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (cur.status !== "draft" && auth.user.role !== "admin") return NextResponse.json({ error: "Only an admin can delete a document that was already issued. Cancel it instead." }, { status: 403 });
  if (cur.payments.length) return NextResponse.json({ error: "This invoice has payments recorded. Remove them first, or cancel the invoice." }, { status: 400 });
  removeInvoice(id);
  audit(auth.user.id, `${cur.type}.delete`, cur.number);
  return NextResponse.json({ ok: true });
}
