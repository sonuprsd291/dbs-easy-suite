import { formatINR } from "@/lib/gst";
import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice } from "@/lib/invoice-api";
import { getInvoice } from "@/lib/invoice-db";
import { publicLink } from "@/lib/invoice-send";
import { aiConfigured, aiError, aiLimited, aiText } from "@/lib/ai-assist";
import { aboutBusiness } from "@/lib/ai-knowledge";

const inr = (paise: number) => formatINR(paise);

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
  const firm = b.tone === "firm";
  const due = Math.max(0, inv.total - inv.paid);
  const today = new Date().toISOString().slice(0, 10);
  const late = inv.dueDate && inv.dueDate < today ? Math.round((Date.parse(today) - Date.parse(inv.dueDate)) / 86_400_000) : 0;
  const quote = inv.type === "quote";
  // A full address even when APP_URL isn't set
  const rel = publicLink(inv);
  const link = rel.startsWith("/") ? req.nextUrl.origin + rel : rel;
  const facts = [
    `${quote ? "Quote" : "Invoice"} ${inv.number} for ${inv.customerName}, issued ${inv.issueDate}`,
    `Total ${inr(inv.total)}${quote ? "" : `, paid ${inr(inv.paid)}, balance due ${inr(due)}`}`,
    inv.dueDate && !quote ? `Due date ${inv.dueDate}${late ? ` (${late} days overdue)` : ""}` : "",
    `Items: ${inv.items.slice(0, 6).map((i) => i.description).join(", ")}`,
    `Link to view${quote ? " and accept" : " and pay"}: ${link}`,
    `From: ${inv.seller?.name || ""}`,
  ].filter(Boolean).join("\n");
  const task = quote
    ? `Write a short WhatsApp follow-up to the customer about this quote: ask if they had a chance to look, offer to answer questions. ${firm ? "Ask for a decision politely, mention it may need revising later." : "Warm and light."}`
    : `Write a short WhatsApp payment reminder for this invoice. ${firm ? "Polite but firm: it is overdue, ask for payment by a specific near date and to share the payment reference." : "Friendly and gentle, assume they may have missed it."}`;
  try {
    const message = await aiText(`${aboutBusiness()}${task} Include the amount, the number and the link exactly as given. 3-5 short lines, no subject line, sign off with the business name.`, facts, 500);
    return NextResponse.json({ message });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
