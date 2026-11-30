import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { getLeadAdsConfig } from "@/lib/meta-leads";
import { connect, socialConfig, socialOn } from "@/lib/social";

const mask = (t: string) => (t ? `${t.slice(0, 4)}…${t.slice(-4)}` : "");

/** Core settings → Instagram & Facebook: what's connected */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const c = socialConfig(), m = getLeadAdsConfig();
  return NextResponse.json({
    on: socialOn(), via: db.settings.get("social.via") || "manual", pageId: c.pageId, pageName: c.pageName, igUsername: c.igUsername, hasToken: !!c.token,
    ownToken: !!db.settings.get("social.pageToken"), tokenHint: mask(db.settings.get("social.pageToken") || ""),
    webhook: { url: `${process.env.APP_URL?.replace(/\/+$/, "") || req.nextUrl.origin}/api/meta/leads/webhook`, verifyToken: !!m.verifyToken, appSecret: !!m.appSecret },
  });
}

/** { pageId?, token? } → save, then check the Page, find Instagram and subscribe to messages and comments */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { pageId?: unknown; token?: unknown };
  if (typeof b.pageId === "string" && b.pageId.trim()) {
    if (!/^\d{5,30}$/.test(b.pageId.trim())) return NextResponse.json({ error: "The Page ID is a number, e.g. 104523456789012" }, { status: 400 });
    db.settings.set("meta.pageId", b.pageId.trim());
  }
  if (typeof b.token === "string" && b.token.trim()) db.settings.set("social.pageToken", b.token.trim());
  try {
    const r = await connect();
    audit(auth.user.id, "social.connect", `${r.pageName}${r.igUsername ? ` + @${r.igUsername}` : ""}`);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not reach Meta" }, { status: 400 });
  }
}
