import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { buildHome } from "@/lib/home";

/** The Core dashboard: what needs this person across every app they can open. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(await buildHome(auth.user), { headers: { "Cache-Control": "private, no-store" } });
}
