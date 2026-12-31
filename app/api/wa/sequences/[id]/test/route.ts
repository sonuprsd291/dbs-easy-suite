import { NextRequest, NextResponse } from "next/server";
import { fillFor, waNumber } from "@/lib/broadcast";
import { bad, cleanTemplate, notFound, requireWa } from "@/lib/wa-marketing";
import { waSequences } from "@/lib/wa-sequences";
import { sendWhatsAppText } from "@/lib/whatsapp";

const SAMPLE = { invoice_number: "INV-001", amount_due: "₹1,000", due_date: "1 Jan 2027", invoice_link: "https://example.com" };
/** One message to yourself: { to, template }. Tapping its buttons does nothing. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  if (!waSequences.get((await params).id)) return notFound();
  const b = (await req.json().catch(() => ({}))) as { to?: string; template?: unknown };
  const phone = waNumber(b.to), t = cleanTemplate(b.template);
  if (!phone) return bad("Enter a WhatsApp number, with the country code if it isn't Indian");
  if ("error" in t || !t.value.name) return bad("Pick an approved template first");
  const values = t.value.params.map((p) => fillFor(p, { name: g.user.name, company: null, phone }, SAMPLE));
  const r = await sendWhatsAppText(phone, `[Template ${t.value.name}] ${values.join(" | ")}`, { ...t.value, params: values }, undefined, "sequence");
  return r.ok ? NextResponse.json({ ok: true }) : bad(`WhatsApp didn't take it: ${r.error}`, 502);
}
