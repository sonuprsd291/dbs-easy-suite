import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { collect, register, type FbResult, type WaResult } from "@/lib/meta-connect";
import { publicOrigin } from "@/lib/mcp/server";
import { connect as subscribePage } from "@/lib/social";

/**
 * After signing in on the connect service.
 *  facebook: { kind, handoff } → the Pages to pick from; { kind, handoff, pageId, leads } → saves that Page and subscribes it
 *  whatsapp: { kind, handoff } → saves the number and token
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { kind?: string; handoff?: string; pageId?: string; leads?: boolean };
  const kind = b.kind === "whatsapp" ? "whatsapp" : "facebook";
  const handoff = typeof b.handoff === "string" ? b.handoff : "";
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(handoff)) return NextResponse.json({ error: "This link isn't valid" }, { status: 400 });
  const origin = publicOrigin(req);
  try {
    const r = await collect(kind, handoff);
    if (r.kind === "whatsapp") {
      const w = r as WaResult;
      db.settings.set("wa.phoneNumberId", w.phoneNumberId);
      db.settings.set("wa.accessToken", w.token);
      db.settings.set("wa.wabaId", w.wabaId);
      db.settings.set("wa.via", "connect");
      await register("whatsapp", handoff, [w.wabaId], origin);
      audit(auth.user.id, "whatsapp.connect", `${w.displayPhone ?? w.phoneNumberId} via Facebook sign-in`);
      return NextResponse.json({ done: true, kind, displayPhone: w.displayPhone, verifiedName: w.verifiedName, pin: w.pin });
    }
    const f = r as FbResult;
    if (!b.pageId) return NextResponse.json({ kind, pages: f.pages.map(({ token: _t, ...p }) => p) });
    const pg = f.pages.find((p) => p.id === b.pageId);
    if (!pg) return NextResponse.json({ error: "Pick one of the Pages you shared" }, { status: 400 });
    db.settings.set("meta.pageId", pg.id);
    db.settings.set("social.pageToken", pg.token);
    if (b.leads !== false) db.settings.set("meta.leadsToken", pg.token);
    db.settings.set("social.via", "connect");
    const sub = await subscribePage();
    await register("facebook", handoff, [pg.id, pg.igId].filter((x): x is string => !!x), origin);
    audit(auth.user.id, "social.connect", `${pg.name}${pg.igUsername ? ` + @${pg.igUsername}` : ""} via Facebook sign-in`);
    return NextResponse.json({ done: true, kind, pageName: sub.pageName, igUsername: sub.igUsername, warning: sub.warning });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not finish connecting" }, { status: 400 });
  }
}
