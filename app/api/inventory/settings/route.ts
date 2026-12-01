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
  for (const k of ["invoices", "jobs", "accounts"]) { const v = (b.links as Record<string, unknown> | undefined)?.[k]; if (typeof v === "boolean") set[`inventory.link.${k}`] = v ? "1" : "0"; }
  // The approval limit is what makes managers ask an admin, so only an admin can change it
  if (b.poApproveAbove !== undefined && auth.user.role !== "admin") return NextResponse.json({ error: "Only an admin can change the approval limit" }, { status: 403 });
  if (typeof b.poApproveAbove === "number" && Number.isFinite(b.poApproveAbove) && b.poApproveAbove >= 0) set["inventory.poApproveAbove"] = String(Math.round(b.poApproveAbove));
  if (typeof b.poTerms === "string") set["inventory.poTerms"] = b.poTerms.trim().slice(0, 2000);
  if (Object.keys(set).length) { db.settings.setMany(set); audit(auth.user.id, "inventory.settings", Object.entries(set).map(([k, v]) => `${k}=${v}`).join(", ")); }
  return NextResponse.json({ ok: true });
}
