import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { fireConversions } from "@/lib/conversions";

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
  return NextResponse.json(lead, { status: 201 });
}
