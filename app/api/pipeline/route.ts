import { NextResponse } from "next/server";
import db from "@/lib/db";

export async function GET() {
  const stages = db.stage.findManyWithLeads();
  return NextResponse.json(stages);
}
