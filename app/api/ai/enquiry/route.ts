import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { aiConfigured, aiError, aiJson, aiLimited } from "@/lib/ai-assist";
import { num, str } from "@/lib/ai-upload";

/** POST { text } → lead details read from a pasted enquiry (IndiaMART/JustDial mail, a forwarded WhatsApp, an email). Nothing is saved. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 8000) : "";
  if (text.length < 10) return NextResponse.json({ error: "Paste the enquiry first" }, { status: 400 });
  try {
    const r = await aiJson<Record<string, unknown>>(`Read this customer enquiry and pull out the buyer's details as
{"name": "buyer's name", "company": "buyer's company or empty", "phone": "mobile with country code if shown", "email": "", "city": "", "state": "", "zip": "6-digit PIN or empty",
 "value": expected order value in rupees as a number or 0, "note": "one or two lines: what they want, quantity, and any deadline"}
The buyer is the person asking, not the website or the seller. Empty strings for anything not in the text. Don't guess.`, text, undefined, 600);
    if (!r) return NextResponse.json({ error: "Couldn't read that. Paste the full enquiry." }, { status: 502 });
    return NextResponse.json({ name: str(r.name), company: str(r.company), phone: str(r.phone, 40), email: str(r.email).toLowerCase(), city: str(r.city, 80), state: str(r.state, 80), zip: /^\d{6}$/.test(str(r.zip, 6)) ? str(r.zip, 6) : "", value: num(r.value) || 0, note: str(r.note, 600) });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
