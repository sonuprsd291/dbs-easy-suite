import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { fireConversions } from "@/lib/conversions";
import { sendPushToAll } from "@/lib/push";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const lead = db.lead.create({
    name: body.name,
    company: body.company,
    value: body.value ?? 0,
    phone: body.phone,
    email: body.email,
    source: body.source ?? "manual",
    stageId: body.stageId ?? "new",
  });
  fireConversions(lead).catch((e) => console.warn("[conversions]", e));
  sendPushToAll({ title: "New Lead", body: `${lead.name}${lead.company ? ` · ${lead.company}` : ""}`, url: "/" }).catch(() => {});
  return NextResponse.json(lead, { status: 201 });
}
