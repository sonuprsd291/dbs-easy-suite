import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const stages = await prisma.stage.findMany({
    orderBy: { position: "asc" },
    include: {
      leads: {
        orderBy: { createdAt: "desc" },
      },
    },
  });
  return NextResponse.json(stages);
}
