import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const stages = db.stage.findManyWithLeads();
  return NextResponse.json(stages);
}
