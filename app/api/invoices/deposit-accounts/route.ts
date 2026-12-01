import { enabledModules } from "@/lib/licence";
import { NextRequest, NextResponse, connection } from "next/server";
import { requireInvoiceUser } from "@/lib/invoice-api";
import { accounts, acSettings } from "@/lib/accounts-db";

/** When Accounts is on: the bank and cash accounts a payment can go into (for the payment form). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  if (!enabledModules().includes("accounts")) return NextResponse.json({ accounts: [] });
  const list = accounts.list().filter((a) => a.sub === "bank" || a.sub === "cash").map((a) => ({ id: a.id, name: a.name, sub: a.sub }));
  return NextResponse.json({ accounts: list, defaultId: acSettings().depositAccountId || accounts.list().find((a) => a.sysKey === "bank")?.id || list.find((a) => a.sub === "bank")?.id || "" });
}
