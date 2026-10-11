import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";

// Keys that should never be returned in plain text (masked in GET)
const SENSITIVE_KEYS = new Set([
  "wa.accessToken",
  "meta.accessToken",
  "google.developerToken",
  "google.clientSecret",
  "google.refreshToken",
  "vapid.privateKey",
]);

export async function GET() {
  try {
    const all = db.settings.getAll();
    // Mask sensitive values
    const masked: Record<string, string> = {};
    for (const [k, v] of Object.entries(all)) {
      masked[k] = SENSITIVE_KEYS.has(k) && v ? "••••••••" : v;
    }
    return NextResponse.json(masked);
  } catch (err) {
    console.error("[settings GET]", err);
    return NextResponse.json({}, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body: Record<string, string> = await req.json();
    // Only save non-empty values; skip masked placeholders
    const toSave: Record<string, string> = {};
    for (const [k, v] of Object.entries(body)) {
      if (typeof v === "string" && v.trim() !== "" && v !== "••••••••") {
        toSave[k] = v.trim();
      }
    }
    if (Object.keys(toSave).length > 0) {
      db.settings.setMany(toSave);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[settings POST]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
