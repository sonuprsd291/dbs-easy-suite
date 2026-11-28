import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";

const KEYS = { prefix: "repair.prefix", terms: "repair.terms", warrantyDays: "repair.warrantyDays" } as const;

/** Repair pack settings: job number prefix, job sheet terms, repair warranty days. Anyone in the CRM can read (for the job sheet). */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({
    prefix: db.settings.get(KEYS.prefix) || "JOB",
    terms: db.settings.get(KEYS.terms) || "Please collect your device within 30 days of being told it is ready. We are not responsible for data on the device; keep a backup. Repairs carry a 90-day warranty on the work done.",
    warrantyDays: Number(db.settings.get(KEYS.warrantyDays)) || 90,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const out: Record<string, string> = {};
  if (typeof b.prefix === "string") out[KEYS.prefix] = b.prefix.replace(/[^A-Za-z0-9-]/g, "").slice(0, 8).toUpperCase() || "JOB";
  if (typeof b.terms === "string") out[KEYS.terms] = b.terms.slice(0, 2000);
  if (b.warrantyDays !== undefined) out[KEYS.warrantyDays] = String(Math.min(3650, Math.max(0, Math.round(Number(b.warrantyDays) || 0))));
  db.settings.setMany(out);
  return NextResponse.json({ ok: true });
}
