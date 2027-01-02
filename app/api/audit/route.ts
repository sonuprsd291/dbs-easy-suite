import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { visibleEntries } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(visibleEntries(db.auditLog.list(300), auth.raw));
}
