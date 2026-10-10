import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { fireConversions } from "@/lib/conversions";
import { sendPushToAll } from "@/lib/push";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, phone, email, company, notes, source,
            utmSource, utmMedium, utmCampaign, utmContent, utmTerm,
            fbclid, gclid } = body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400, headers: CORS });
    }

    const lead = db.lead.create({
      name: name.trim(),
      phone: phone?.trim() || null,
      email: email?.trim() || null,
      company: company?.trim() || null,
      notes: notes?.trim() || null,
      source: source || "form",
      stageId: "new",
      utmSource: utmSource || null,
      utmMedium: utmMedium || null,
      utmCampaign: utmCampaign || null,
      utmContent: utmContent || null,
      utmTerm: utmTerm || null,
      fbclid: fbclid || null,
      gclid: gclid || null,
    });

    // Fire conversions + push asynchronously — don't await so the response is instant
    fireConversions(lead).catch((e) => console.warn("[conversions]", e));
    sendPushToAll({ title: "New Lead", body: `${lead.name}${lead.company ? ` · ${lead.company}` : ""}`, url: "/" }).catch(() => {});

    return NextResponse.json({ success: true, id: lead.id }, { status: 201, headers: CORS });
  } catch (err) {
    console.error("[form POST]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500, headers: CORS });
  }
}
