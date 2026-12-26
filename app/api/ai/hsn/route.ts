import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { aiConfigured, aiError, aiJson, aiLimited } from "@/lib/ai-assist";
import { str } from "@/lib/ai-upload";
import { UNITS } from "@/lib/units";
import { officialCode, ownItemCode } from "@/lib/hsn";

const RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

/** POST { name, description? } → { hsn, gstRate, unit, category, note, source }: suggested tax details for a product or service: from your own items, else from the AI, checked against the official code list. Nothing is saved. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  const name = str(b.name, 200);
  if (name.length < 2) return NextResponse.json({ error: "Type the item name first" }, { status: 400 });
  // Your own items first: no AI needed when you already use a code for the same thing
  const own = await ownItemCode(name);
  if (own) return NextResponse.json({ hsn: own.hsn, gstRate: own.gstRate, unit: UNITS.includes(own.unit as (typeof UNITS)[number]) ? own.unit : "", category: "", source: "own",
    note: `Same code as your item "${own.item}": ${own.description.slice(0, 160)}.${own.gstRate == null ? " Your items use different GST rates, so choose the rate." : ""}` });
  try {
    const r = await aiJson<Record<string, unknown>>(
      `Suggest Indian GST details for this item. Goods get an HSN code (6 or 8 digits where you are sure, else 4), services get a SAC code (6 digits starting 99).
Use the GST rates in force now (from 22 September 2025 most goods and services are at 5% or 18%, luxury and sin goods 40%, a few at 0%, 0.25% or 3%).
Reply as {"codes": ["best code, digits only", "next best", "third"], "gstRate": number for the best code, "unit": one of ${JSON.stringify(UNITS)}, "category": "a short product category", "note": "one short line on why, mentioning if it depends on details like price or material"}`,
      `Item: ${name}${b.description ? `\nDetails: ${str(b.description, 500)}` : ""}`, undefined, 400);
    const codes = (Array.isArray(r?.codes) ? r.codes : []).map((c) => str(c, 12)).filter(Boolean).slice(0, 3);
    const found = await officialCode(codes);
    if (!found) return NextResponse.json({ error: "The AI's codes aren't on the official GST list, so nothing was filled in. Add more detail to the name, or ask your accountant." }, { status: 502 });
    // The rate was given for the best code: if another one was used, it may not apply
    const rate = found.code === codes[0].replace(/\D/g, "") || found.shortened && codes[0].replace(/\D/g, "").startsWith(found.code) ? Number(r?.gstRate) : NaN;
    return NextResponse.json({
      hsn: found.code, gstRate: RATES.includes(rate) ? rate : null, source: "ai",
      unit: UNITS.includes(str(r?.unit, 20) as (typeof UNITS)[number]) ? str(r?.unit, 20) : "", category: str(r?.category, 60),
      note: `On the official GST list as: ${found.description.slice(0, 200)}.${found.shortened ? ` Only the ${found.code.length}-digit heading could be confirmed.` : ""} ${RATES.includes(rate) ? "The rate is the AI's suggestion and isn't checked." : "No rate was filled in, so choose it yourself."}`,
    });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
