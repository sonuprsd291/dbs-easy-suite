import { syncCoreMailbox } from "@/lib/email-core";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";

// Settings the server will make requests to: public https addresses only, never this machine or its network
const OUTBOUND_URL_KEYS = new Set(["gst.url", "meta.connectUrl"]);
function okOutboundUrl(v: string): boolean {
  try {
    const u = new URL(v.replace(/\{[a-z]+\}/gi, "x")); // GST providers use {gstin}/{key} placeholders
    const h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password) return false;
    if (["localhost", "[::1]"].includes(h) || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.startsWith("[") || /\.(local|internal|localhost)$/.test(h) || !h.includes(".")) return false;
    return true;
  } catch { return false; }
}

// Only these keys can be written from the UI
const ALLOWED_PREFIXES = ["brand.", "wa.", "meta.", "google.", "ga4.", "vapid.", "smtp.", "assign.", "fieldrules.", "goals.", "game.", "modules.", "board.", "ooo.", "gst.", "leads.", "features.", "menu.", "login.", "ai."];

// Never returned in plain text (masked in GET)
const SENSITIVE_KEYS = new Set([
  "wa.accessToken",
  "wa.appSecret",
  "wa.verifyToken",
  "meta.accessToken",
  "meta.appSecret",
  "meta.leadsToken",
  "meta.leadVerifyToken",
  "google.developerToken",
  "google.clientSecret",
  "google.refreshToken",
  "ga4.apiSecret",
  "vapid.privateKey",
  "smtp.pass",
  "gst.apiKey",
  "ai.apiKey",
  "login.googleClientSecret",
]);

const MASK = "••••••••";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  try {
    const masked: Record<string, string> = {};
    for (const [k, v] of Object.entries(db.settings.getAll())) {
      if (!ALLOWED_PREFIXES.some((p) => k.startsWith(p))) continue;
      masked[k] = SENSITIVE_KEYS.has(k) && v ? MASK : v;
    }
    return NextResponse.json(masked, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[settings GET]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  try {
    const body: Record<string, unknown> = await req.json();
    const toSave: Record<string, string> = {};
    const toClear: string[] = [];
    for (const [k, v] of Object.entries(body)) {
      if (!ALLOWED_PREFIXES.some((p) => k.startsWith(p)) || typeof v !== "string" || v === MASK) continue;
      if (v.trim() === "") {
        // Empty non-secret field = clear it (e.g. remove logo). Secrets left blank are kept.
        if (!SENSITIVE_KEYS.has(k)) toClear.push(k);
      } else if (OUTBOUND_URL_KEYS.has(k) && !okOutboundUrl(v.trim())) {
        return NextResponse.json({ error: `${k === "gst.url" ? "The GST provider address" : "The connect service address"} must be a public https:// address` }, { status: 400 });
      } else {
        toSave[k] = v.trim();
      }
    }
    if (Object.keys(toSave).length) db.settings.setMany(toSave);
    if (Object.keys(toSave).some((k) => k.startsWith("smtp."))) try { syncCoreMailbox(); } catch { /* Email not in use */ }
    for (const k of toClear) db.settings.delete(k);
    const changed = [...Object.keys(toSave), ...toClear];
    if (changed.length) audit(auth.user.id, "settings.update", changed.join(", "));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[settings POST]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
