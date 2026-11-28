import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireInventory } from "@/lib/inventory-api";

/** { allowNegative?: boolean, lowAlerts?: boolean } */
export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const set: Record<string, string> = {};
  if (typeof b.allowNegative === "boolean") set["inventory.allowNegative"] = b.allowNegative ? "1" : "0";
  if (typeof b.lowAlerts === "boolean") set["inventory.lowAlerts"] = b.lowAlerts ? "1" : "0";
  if (typeof b.expiryDays === "number" && Number.isInteger(b.expiryDays) && b.expiryDays >= 0 && b.expiryDays <= 365) set["inventory.expiryDays"] = String(b.expiryDays);
  if (typeof b.poTerms === "string") set["inventory.poTerms"] = b.poTerms.trim().slice(0, 2000);
  if (Object.keys(set).length) { db.settings.setMany(set); audit(auth.user.id, "inventory.settings", Object.entries(set).map(([k, v]) => `${k}=${v}`).join(", ")); }
  return NextResponse.json({ ok: true });
}
