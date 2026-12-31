import { NextRequest, NextResponse } from "next/server";
import { requireWa } from "@/lib/wa-marketing";
import { waHealth } from "@/lib/wa-health";

/** What Meta says about the account. Asked apart from the rest, so a slow answer never holds up the page. */
export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  return NextResponse.json({ health: await waHealth() });
}
