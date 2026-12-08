import { NextRequest, NextResponse } from "next/server";
import { canAssignTo } from "@/lib/access";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

/** Active teammates (names only) for assigning tasks. Any signed-in user. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  // canAssign: false for people a branch manager can't hand leads to (outside their branches)
  return NextResponse.json(db.user.findAll().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, ...(canAssignTo(auth.user, u.id) ? {} : { canAssign: false }) })));
}
