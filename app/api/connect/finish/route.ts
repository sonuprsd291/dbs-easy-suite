import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { collect, done, isKind, register, type FbResult, type WaResult } from "@/lib/connect";
import { publicOrigin } from "@/lib/mcp/server";
import { saveSnapshot } from "@/lib/connect-snapshots";
import { connect as subscribePage } from "@/lib/social";

/**
 * Back from the connect service.
 *  facebook:  { kind, handoff } → the Pages and Pixels to pick from;
 *             { kind, handoff, choose: true, pageId?, pixelId?, leads } → saves the Page (inbox + leads) and/or the Pixel (Conversions API)
 *  whatsapp:  { kind, handoff } → saves the number and token
 *  google:    { kind, handoff } → Google Ads conversions sign-in
 *  microsoft: { kind, handoff } → sends email from that Outlook / Microsoft 365 mailbox
 *  zoho:      { kind, handoff } → sends email from that Zoho Mail mailbox
 *  linkedin:  { kind, handoff } → LinkedIn account
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { kind?: string; handoff?: string; choose?: boolean; pageId?: string; pixelId?: string; leads?: boolean };
  if (!isKind(b.kind)) return NextResponse.json({ error: "Unknown connection" }, { status: 400 });
  const kind = b.kind;
  const handoff = typeof b.handoff === "string" ? b.handoff : "";
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(handoff)) return NextResponse.json({ error: "This link isn't valid" }, { status: 400 });
  const origin = publicOrigin(req);
  try {
    const r = await collect(kind, handoff);
    // Keep a copy of the connection settings first, so a wrong connection can be undone (Settings → Data → Backups)
    if (r.kind !== "facebook" || b.choose) saveSnapshot(`Before connecting ${kind}`);
    if (r.kind === "whatsapp") {
      const w = r as WaResult;
      db.settings.set("wa.phoneNumberId", w.phoneNumberId);
      db.settings.set("wa.accessToken", w.token);
      db.settings.set("wa.wabaId", w.wabaId);
      db.settings.set("wa.via", "connect");
      db.settings.set("wa.tokenRenewedAt", String(Date.now()));
      await register("whatsapp", handoff, [w.wabaId], origin);
      audit(auth.user.id, "whatsapp.connect", `${w.displayPhone ?? w.phoneNumberId} via Facebook sign-in`);
      return NextResponse.json({ done: true, kind, displayPhone: w.displayPhone, verifiedName: w.verifiedName, pin: w.pin });
    }
    if (r.kind === "google") {
      // Older connect services don't send the list: they only asked for Ads conversions
      const products = r.products?.length ? r.products : ["conversions"];
      db.settings.setMany({ "connect.googleRefreshToken": r.refreshToken, "google.via": "connect", "google.connectEmail": r.email, "google.connectProducts": products.join(",") });
      done(kind, handoff);
      audit(auth.user.id, "google.connect", `${r.email} via Google sign-in (${products.join(", ")})`);
      return NextResponse.json({ done: true, kind, email: r.email, products });
    }
    if (r.kind === "microsoft") {
      db.settings.setMany({ "mail.provider": "microsoft", "mail.msRefreshToken": r.refreshToken, "mail.msEmail": r.email, "mail.msName": r.name });
      done(kind, handoff);
      audit(auth.user.id, "email.connect", `${r.email} via Microsoft sign-in`);
      return NextResponse.json({ done: true, kind, email: r.email });
    }
    if (r.kind === "zoho") {
      db.settings.setMany({
        "mail.provider": "zoho", "mail.zohoRefreshToken": r.refreshToken, "mail.zohoAccountsServer": r.accountsServer, "mail.zohoApi": r.mailApi,
        "mail.zohoAccountId": r.accountId, "mail.zohoEmail": r.email, "mail.zohoName": r.name,
      });
      done(kind, handoff);
      audit(auth.user.id, "email.connect", `${r.email} via Zoho sign-in`);
      return NextResponse.json({ done: true, kind, email: r.email });
    }
    if (r.kind === "linkedin") {
      db.settings.setMany({
        "linkedin.accessToken": r.accessToken, "linkedin.refreshToken": r.refreshToken ?? "", "linkedin.expiresAt": String(r.expiresAt),
        "linkedin.id": r.id, "linkedin.name": r.name, "linkedin.email": r.email, "linkedin.picture": r.picture,
      });
      done(kind, handoff);
      audit(auth.user.id, "linkedin.connect", r.name || r.email);
      return NextResponse.json({ done: true, kind, name: r.name, email: r.email });
    }

    const f = r as FbResult;
    const pixels = f.pixels ?? [];
    if (!b.choose) return NextResponse.json({ kind, pages: f.pages.map(({ token: _t, ...p }) => p), pixels });
    const pg = b.pageId ? f.pages.find((p) => p.id === b.pageId) : null;
    const px = b.pixelId ? pixels.find((p) => p.id === b.pixelId) : null;
    if ((b.pageId && !pg) || (b.pixelId && !px)) return NextResponse.json({ error: "Pick one of the Pages or Pixels you shared" }, { status: 400 });
    if (!pg && !px) return NextResponse.json({ error: "Pick a Page or a Pixel" }, { status: 400 });
    if (px && f.userToken) db.settings.setMany({ "meta.pixelId": px.id, "meta.accessToken": f.userToken, "meta.via": "connect" });
    if (!pg) {
      done("facebook", handoff);
      audit(auth.user.id, "meta.connect", `Pixel ${px!.name} via Facebook sign-in`);
      return NextResponse.json({ done: true, kind, pixelName: px!.name });
    }
    db.settings.set("meta.pageId", pg.id);
    db.settings.set("social.pageToken", pg.token);
    if (b.leads !== false) db.settings.set("meta.leadsToken", pg.token);
    db.settings.set("social.via", "connect");
    const sub = await subscribePage({ leads: b.leads !== false });
    await register("facebook", handoff, [pg.id, pg.igId].filter((x): x is string => !!x), origin);
    audit(auth.user.id, "social.connect", `${pg.name}${pg.igUsername ? ` + @${pg.igUsername}` : ""}${px ? ` + Pixel ${px.name}` : ""} via Facebook sign-in`);
    return NextResponse.json({ done: true, kind, pageName: sub.pageName, igUsername: sub.igUsername, pixelName: px?.name ?? null, warning: sub.warning });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not finish connecting" }, { status: 400 });
  }
}
