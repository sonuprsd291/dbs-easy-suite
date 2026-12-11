import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { aiConfigured, aiError, aiJson, aiLimited } from "@/lib/ai-assist";
import { readAiUpload, str } from "@/lib/ai-upload";
import { GST_STATES, validGstin } from "@/lib/gst";

/** POST multipart "file" (photo of a visiting card, or a letterhead/PDF) → the person's details for the New person form. Nothing is saved. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const up = await readAiUpload(req);
  if ("error" in up) return NextResponse.json({ error: up.error }, { status: 400 });
  try {
    const r = await aiJson<Record<string, unknown>>(`Read this visiting card (business card) or document and reply as
{"name": "person's full name", "company": "company name", "jobTitle": "", "phone": "main mobile with country code if shown", "altPhone": "another phone or empty", "email": "", "altEmail": "",
 "website": "", "linkedin": "LinkedIn URL or empty", "address": "street address without city/state/PIN", "city": "", "state": "Indian state name or empty", "pincode": "6-digit PIN or empty", "gstin": "15-character GSTIN or empty"}
Use empty strings for anything not on the card. Don't guess.`, "", [up.file], 800);
    if (!r) return NextResponse.json({ error: "Couldn't read that card. Try a clearer photo." }, { status: 502 });
    const st = str(r.state, 60).toLowerCase();
    const gstin = str(r.gstin, 15).toUpperCase();
    return NextResponse.json({
      name: str(r.name), company: str(r.company), jobTitle: str(r.jobTitle, 120), phone: str(r.phone, 40), altPhone: str(r.altPhone, 40),
      email: str(r.email).toLowerCase(), altEmail: str(r.altEmail).toLowerCase(), website: str(r.website), linkedin: str(r.linkedin),
      address: str(r.address, 300), city: str(r.city, 80), state: GST_STATES.find((s) => s.name.toLowerCase() === st.replace(/\band\b/, "&"))?.code ?? "",
      pincode: /^\d{6}$/.test(str(r.pincode, 6)) ? str(r.pincode, 6) : "", gstin: validGstin(gstin) ? gstin : "",
    });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
