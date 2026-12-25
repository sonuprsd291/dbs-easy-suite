import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { availableConnect, googleConnection } from "@/lib/connect";
import { saveSnapshot } from "@/lib/connect-snapshots";
import { getSmtpConfig, mailProvider } from "@/lib/mailer";
import { socialConfig } from "@/lib/social";

const get = (k: string) => db.settings.get(k) || "";

/** What the DBS connect service offers, and what is connected through it */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { kinds, googleProducts } = await availableConnect();
  const gc = googleConnection();
  const exp = Number(get("linkedin.expiresAt")) || 0;
  const sc = socialConfig();
  return NextResponse.json({
    kinds,
    googleProducts,
    google: gc ? { email: gc.email, products: gc.products } : null,
    microsoft: get("mail.provider") === "microsoft" && get("mail.msRefreshToken") ? { email: get("mail.msEmail"), name: get("mail.msName") } : null,
    zoho: get("mail.provider") === "zoho" && get("mail.zohoRefreshToken") ? { email: get("mail.zohoEmail"), name: get("mail.zohoName") } : null,
    linkedin: get("linkedin.accessToken") ? { name: get("linkedin.name"), email: get("linkedin.email"), picture: get("linkedin.picture"), expiresAt: exp, expired: !!exp && exp < Date.now() } : null,
    pixel: get("meta.via") === "connect" && get("meta.pixelId") ? { id: get("meta.pixelId") } : null,
    signIn: get("login.googleVia") === "connect",
    // A Page and its token, from Continue with Facebook or entered by hand
    social: !!(sc.pageId && sc.token),
    mail: { via: mailProvider(), smtpFrom: getSmtpConfig().from },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

/** { disconnect: "google" | "microsoft" | "zoho" | "linkedin" | "pixel" } → forget that sign-in. { signIn: boolean } → team Google sign-in through DBS. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { disconnect?: string; signIn?: boolean };
  if (typeof b.signIn === "boolean") {
    saveSnapshot("Before changing Google sign-in");
    db.settings.set("login.googleVia", b.signIn ? "connect" : "");
    audit(auth.user.id, "settings.update", `Google sign-in through DBS ${b.signIn ? "on" : "off"}`);
    return NextResponse.json({ ok: true });
  }
  const keys: Record<string, string[]> = {
    // google.refreshToken only for connections made before the token was kept apart (it held the connect token then)
    google: ["connect.googleRefreshToken", "google.via", "google.connectEmail", "google.connectProducts", ...(get("connect.googleRefreshToken") ? [] : ["google.refreshToken"])],
    microsoft: ["mail.provider", "mail.msRefreshToken", "mail.msEmail", "mail.msName"],
    zoho: ["mail.provider", "mail.zohoRefreshToken", "mail.zohoAccountsServer", "mail.zohoApi", "mail.zohoAccountId", "mail.zohoEmail", "mail.zohoName"],
    linkedin: ["linkedin.accessToken", "linkedin.refreshToken", "linkedin.expiresAt", "linkedin.id", "linkedin.name", "linkedin.email", "linkedin.picture"],
    pixel: ["meta.pixelId", "meta.accessToken", "meta.via"],
  };
  const list = keys[b.disconnect ?? ""];
  if (!list) return NextResponse.json({ error: "Unknown connection" }, { status: 400 });
  if (b.disconnect === "google" && get("google.via") !== "connect") return NextResponse.json({ error: "Not connected through DBS" }, { status: 400 });
  if ((b.disconnect === "microsoft" || b.disconnect === "zoho") && get("mail.provider") !== b.disconnect) return NextResponse.json({ error: "Not connected" }, { status: 400 });
  if (b.disconnect === "pixel" && get("meta.via") !== "connect") return NextResponse.json({ error: "Not connected through DBS" }, { status: 400 });
  saveSnapshot(`Before disconnecting ${b.disconnect}`);
  for (const k of list) db.settings.set(k, "");
  audit(auth.user.id, `${b.disconnect}.disconnect`, "DBS connect");
  return NextResponse.json({ ok: true });
}
