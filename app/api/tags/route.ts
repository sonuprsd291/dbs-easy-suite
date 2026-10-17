import { NextRequest, NextResponse } from "next/server";
import { connection } from "next/server";
import db from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { parseTags } from "@/lib/tags";

/** Every tag in use on leads this user can see, most used first (for suggestions). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const counts = new Map<string, number>();
  for (const { leads } of db.stage.findManyWithLeads()) {
    for (const l of leads) {
      if (!canSeeLead(auth.user, l)) continue;
      for (const t of parseTags(l.tags)) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  return NextResponse.json([...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t));
}
