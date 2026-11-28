import { NextRequest, NextResponse, connection } from "next/server";
import { tracking } from "@/lib/inventory-db";
import { requireInventory, seesCost } from "@/lib/inventory-api";

/** Find a serial number: where it is now and its history (bought from, sold on, moved…) */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
  const found = tracking.findSerial(q).map((s) => ({ ...s, history: seesCost(auth.role) ? s.history : s.history.map((m) => ({ ...m, costRate: 0 })) }));
  return NextResponse.json({ serials: found });
}
