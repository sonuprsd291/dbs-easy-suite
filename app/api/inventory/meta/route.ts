import { approvalLimit } from "@/lib/inventory-purchase";
import { linkOn } from "@/lib/inventory-links";
import { enabledModules } from "@/lib/licence";
import { isMailConfigured } from "@/lib/mailer";
import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { featureOn } from "@/lib/features";
import { listBranches } from "@/lib/branches";
import { expiryDays, items, locations, tracking } from "@/lib/inventory-db";
import { canBill, lowAlertsOn, requireInventory, seesCost } from "@/lib/inventory-api";

/** What every Inventory screen needs: role, locations, categories and settings. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const branchesOn = featureOn("branches");
  return NextResponse.json({
    role: auth.role, seesCost: seesCost(auth.role), canBill: canBill(auth.user),
    locations: locations.list(), categories: items.categories(), uses: tracking.usedBy(),
    settings: { allowNegative: db.settings.get("inventory.allowNegative") === "1", lowAlerts: lowAlertsOn(), poTerms: db.settings.get("inventory.poTerms") || "", expiryDays: expiryDays(),
      poApproveAbove: approvalLimit(), links: { invoices: linkOn("invoices"), jobs: linkOn("jobs"), accounts: linkOn("accounts") } },
    apps: { invoice: enabledModules().includes("invoice"), repair: enabledModules().includes("repair"), accounts: enabledModules().includes("accounts") },
    making: featureOn("manufacturing"), admin: auth.user.role === "admin", mail: isMailConfigured(),
    branches: branchesOn ? listBranches().map((b) => ({ id: b.id, name: b.name })) : null,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
