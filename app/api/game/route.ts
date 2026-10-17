import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { buildGame, BADGES, POINTS } from "@/lib/game";

/** Streak, weekly points, monthly goal, badges and (if on) the leaderboard for the signed-in person. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ ...buildGame(auth.user), me: auth.user.id, points: POINTS, badgeCount: BADGES.length });
}
