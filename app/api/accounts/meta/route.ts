import { NextRequest, NextResponse, connection } from "next/server";
import { requireAccounts } from "@/lib/accounts-api";
import { AC_TYPES, TDS_SECTIONS, accounts, acSettings, vendors } from "@/lib/accounts-db";
import db from "@/lib/db";
import { stateFromGstin } from "@/lib/gst";

/** What every Accounts screen needs: my role, the chart, vendors, TDS sections and settings. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "staff");
  if ("error" in auth) return auth.error;
  return NextResponse.json({
    role: auth.role, me: { id: auth.user.id, name: auth.user.name },
    accounts: accounts.list(true).map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, sub: a.sub, sysKey: a.sysKey, archived: a.archived, last4: a.accountNo ? a.accountNo.slice(-4) : null })),
    vendors: vendors.list().filter((v) => !v.archived).map((v) => ({ id: v.id, name: v.name, gstin: v.gstin, state: v.state, tdsSection: v.tdsSection, tdsRate: v.tdsRate })),
    types: AC_TYPES, tdsSections: TDS_SECTIONS, settings: acSettings(),
    sellerState: db.settings.get("inv.state") || stateFromGstin(db.settings.get("inv.gstin") ?? ""),
  });
}
