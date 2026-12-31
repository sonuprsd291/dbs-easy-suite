import { NextRequest, NextResponse } from "next/server";
import { cleanWaAudience, reachOf, requireWa } from "@/lib/wa-marketing";

/** Who would get it right now: the count, the first few names, and who is left out and why */
export async function POST(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const r = reachOf(cleanWaAudience(await req.json().catch(() => null)));
  return NextResponse.json({ count: r.recipients.length, sample: r.recipients.slice(0, 5).map((p) => p.name || `+${p.phone}`), skipped: r.skipped });
}
