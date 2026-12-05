import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, publicBase, logOnLead } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { getInvoice, issueBlock, setStatus } from "@/lib/invoice-db";
import { documentMessages, emailDocument, whatsappDocument } from "@/lib/invoice-send";

type Ctx = { params: Promise<{ id: string }> };

/** Preview: the exact email and WhatsApp text the customer will get, with the link. Sends nothing. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const inv = getInvoice((await params).id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(documentMessages(inv, publicBase(req)), { headers: { "Cache-Control": "private, no-store" } });
}

/** { channel: "email" | "whatsapp" | "link", to?: string } — sends the PDF (email) or the public link (WhatsApp), and marks a draft as sent. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const inv = getInvoice(id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (inv.status === "cancelled") return NextResponse.json({ error: "This document is cancelled" }, { status: 400 });
  if (inv.status === "draft") { const b = issueBlock(inv); if (b) return NextResponse.json({ error: b }, { status: 400 }); }
  const body = (await req.json().catch(() => null)) ?? {};
  const channel = body.channel;
  const link = `${publicBase(req)}/i/${inv.publicToken}`;

  let result: Record<string, unknown> = { link };
  if (channel === "email") {
    const explicit = body.to != null || body.cc != null || body.bcc != null;
    const r = await emailDocument(inv, explicit ? { to: body.to, cc: body.cc, bcc: body.bcc } : null, publicBase(req));
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    result = { ...result, sentTo: r.to, sentRecipients: r.sentRecipients, failedRecipients: r.failedRecipients };
  } else if (channel === "whatsapp") {
    const r = await whatsappDocument(inv, typeof body.to === "string" ? body.to : null, publicBase(req), { userId: auth.user.id });
    if (!r.ok) return NextResponse.json({ error: r.error, ...result, waLink: r.waLink }, { status: /country code|isn.t connected|24 hours/.test(r.error) ? 400 : 502 });
    result = { ...result, sentTo: r.to, delivery: r.delivery, viaTemplate: r.viaTemplate };
  } else if (channel !== "link") {
    return NextResponse.json({ error: "channel must be email, whatsapp or link" }, { status: 400 });
  }
  const updated = inv.status === "draft" ? setStatus(id, "sent") : inv;
  audit(auth.user.id, `${inv.type}.send.${channel}`, inv.number);
  logOnLead(inv, auth.user.id, `sent by ${channel === "whatsapp" ? "WhatsApp" : channel}`);
  return NextResponse.json({ ...result, invoice: updated });
}
