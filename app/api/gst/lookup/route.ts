import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { gstConfigured, lookupGstin } from "@/lib/gst-lookup";

const hits = new Map<string, number[]>();

/** ?gstin=… → the registered business details (any signed-in person; 30 lookups a minute each). ?fresh=1 skips the saved copy. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  if (p.get("check") === "1") return NextResponse.json({ configured: gstConfigured() });
  const now = Date.now(), mine = (hits.get(auth.user.id) ?? []).filter((t) => now - t < 60_000);
  if (mine.length >= 30) return NextResponse.json({ error: "Too many lookups. Wait a minute and try again." }, { status: 429 });
  hits.set(auth.user.id, [...mine, now]);
  const r = await lookupGstin(p.get("gstin") ?? "", { fresh: p.get("fresh") === "1" && auth.user.role === "admin" });
  return r.ok ? NextResponse.json({ ...r.data, cached: r.cached }) : NextResponse.json({ error: r.error }, { status: r.status });
}
