/** Client portal data by its secret link (the link is the credential). Read-only. */
import { NextRequest, NextResponse } from "next/server";
import { enabledModules } from "@/lib/licence";
import { portal, portalView } from "@/lib/packs/bottling/portal";

type Ctx = { params: Promise<{ token: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const nf = NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!enabledModules().includes("bottling")) return nf;
  const link = portal.byToken((await params).token);
  if (!link) return nf;
  portal.seen(link.token);
  return NextResponse.json(portalView(link.party), { headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}
