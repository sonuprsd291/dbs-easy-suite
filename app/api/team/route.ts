import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

/** Active teammates (names only) for assigning tasks. Any signed-in user. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(db.user.findAll().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name })));
}
