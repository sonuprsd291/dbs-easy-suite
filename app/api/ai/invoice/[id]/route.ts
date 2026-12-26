import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, publicBase } from "@/lib/invoice-api";
import { getInvoice } from "@/lib/invoice-db";
import { aiConfigured, aiError, aiLimited } from "@/lib/ai-assist";
import { documentMessage } from "@/lib/followups";

/**
 * POST { tone: "gentle" | "firm" } → { message }: a payment reminder (invoice with money due) or a follow-up (quote waiting
 * for an answer), ready to send on WhatsApp or email. Nothing is sent.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const inv = getInvoice((await params).id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  try { return NextResponse.json({ message: await documentMessage(inv, b.tone === "firm", publicBase(req)) }); }
  catch (e) { return NextResponse.json({ error: aiError(e) }, { status: 502 }); }
}
