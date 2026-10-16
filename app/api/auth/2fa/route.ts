import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import db from "@/lib/db";
import { requireUser, verifyPassword } from "@/lib/auth";
import { newSecret, otpauthUri, verifyTotp } from "@/lib/totp";
import { getBrand } from "@/lib/config";
import { audit } from "@/lib/audit";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ enabled: !!auth.raw.totpEnabled });
}

/** { action: "start" } → secret + QR · { action: "enable", code } · { action: "disable", password } */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  const u = auth.raw;
  if (b.action === "start") {
    if (u.totpEnabled) return NextResponse.json({ error: "Two-step sign-in is already on" }, { status: 400 });
    const secret = newSecret();
    db.user.setTotp(u.id, secret, false);
    const uri = otpauthUri(secret, u.email, getBrand().name || "CRM");
    return NextResponse.json({ secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
  }
  if (b.action === "enable") {
    const fresh = db.user.findById(u.id);
    if (!fresh?.totpSecret || fresh.totpEnabled) return NextResponse.json({ error: "Start setup first" }, { status: 400 });
    if (!verifyTotp(u.id, fresh.totpSecret, String(b.code ?? ""))) return NextResponse.json({ error: "That code is wrong or expired. Try the newest one." }, { status: 400 });
    db.user.setTotp(u.id, fresh.totpSecret, true);
    audit(u.id, "2fa.enable", u.email);
    return NextResponse.json({ ok: true });
  }
  if (b.action === "disable") {
    if (typeof b.password !== "string" || !verifyPassword(b.password, u.passwordHash)) return NextResponse.json({ error: "Password is incorrect" }, { status: 400 });
    db.user.setTotp(u.id, null, false);
    audit(u.id, "2fa.disable", u.email);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
