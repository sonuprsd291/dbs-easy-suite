import { NextRequest, NextResponse, connection } from "next/server";
import { bad, requireAccounts } from "@/lib/accounts-api";
import { customerList, paymentsMade, paymentsReceived } from "@/lib/accounts-reports";

/** ?type=payments-made|payments-received|customers &from&to */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  const from = p.get("from") || undefined, to = p.get("to") || undefined;
  switch (p.get("type")) {
    case "payments-made": return NextResponse.json({ rows: paymentsMade(from, to) });
    case "payments-received": return NextResponse.json({ rows: paymentsReceived(from, to) });
    case "customers": return NextResponse.json({ rows: customerList() });
    default: return bad("Unknown list");
  }
}
