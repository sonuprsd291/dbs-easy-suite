import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const lead = await prisma.lead.create({
    data: {
      name: body.name,
      company: body.company,
      value: body.value ?? 0,
      phone: body.phone,
      email: body.email,
      source: body.source ?? "manual",
      stageId: body.stageId ?? "new",
    },
  });
  return NextResponse.json(lead, { status: 201 });
}
