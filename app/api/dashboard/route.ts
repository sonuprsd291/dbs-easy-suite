import { seesAllLeads } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { buildStats } from "@/lib/stats";

const RANGES: Record<string, number | null> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365, all: null };

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const q = req.nextUrl.searchParams;
  const range = q.get("range") ?? "30d";
  const tz = Number(q.get("tz"));
  const stats = buildStats({
    days: range in RANGES ? RANGES[range] : 30,
    owner: seesAllLeads(auth.user) ? q.get("owner") || "all" : "me",
    member: !seesAllLeads(auth.user),
    meId: auth.user.id,
    tzMin: Number.isFinite(tz) && Math.abs(tz) <= 14 * 60 ? tz : 0,
    breakdown: (q.get("breakdown") || "source").slice(0, 80),
  });
  return NextResponse.json(stats);
}
