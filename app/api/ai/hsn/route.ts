import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { aiConfigured, aiError, aiJson, aiLimited } from "@/lib/ai-assist";
import { str } from "@/lib/ai-upload";
import { UNITS } from "@/lib/units";

const RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

/** POST { name, description? } → { hsn, gstRate, unit, category, note }: suggested tax details for a product or service. Nothing is saved. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  const name = str(b.name, 200);
  if (name.length < 2) return NextResponse.json({ error: "Type the item name first" }, { status: 400 });
  try {
    const r = await aiJson<Record<string, unknown>>(
      `Suggest Indian GST details for this item. Goods get an HSN code (6 or 8 digits where you are sure, else 4), services get a SAC code (6 digits starting 99).
Use the GST rates in force now (from 22 September 2025 most goods and services are at 5% or 18%, luxury and sin goods 40%, a few at 0%, 0.25% or 3%).
Reply as {"hsn": "digits only", "gstRate": number, "unit": one of ${JSON.stringify(UNITS)}, "category": "a short product category", "note": "one short line on why, mentioning if it depends on details like price or material"}`,
      `Item: ${name}${b.description ? `\nDetails: ${str(b.description, 500)}` : ""}`, undefined, 400);
    const hsn = str(r?.hsn, 12).replace(/\D/g, "");
    const rate = Number(r?.gstRate);
    if (!hsn) return NextResponse.json({ error: "The AI couldn't suggest a code. Add more detail to the name." }, { status: 502 });
    return NextResponse.json({
      hsn, gstRate: RATES.includes(rate) ? rate : null,
      unit: UNITS.includes(str(r?.unit, 20) as (typeof UNITS)[number]) ? str(r?.unit, 20) : "", category: str(r?.category, 60), note: str(r?.note, 240),
    });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
