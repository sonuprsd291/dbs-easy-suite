import { NextRequest, NextResponse, connection } from "next/server";
import { requireInvoiceUser, canSeeInvoice } from "@/lib/invoice-api";
import { dashboard } from "@/lib/invoice-db";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(dashboard((r) => canSeeInvoice(auth.user, r)), { headers: { "Cache-Control": "private, no-store" } });
}
