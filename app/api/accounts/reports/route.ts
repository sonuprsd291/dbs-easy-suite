import { NextRequest, NextResponse, connection } from "next/server";
import { bad, dateParam, requireAccounts } from "@/lib/accounts-api";
import { acToday, fyRange } from "@/lib/accounts-db";
import { balanceSheet, cashFlow, generalLedger, partyBalances, payablesAging, profitAndLoss, purchasesSummary, receivablesAging, trialBalance } from "@/lib/accounts-reports";

/** ?type=pl|bs|tb|cf|aging|customers|vendors &from&to (or &asOf). Defaults to this financial year / today. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAccounts(req, "read");
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  const [fyStart] = fyRange();
  const from = dateParam(p.get("from"), fyStart), to = dateParam(p.get("to"), acToday()), asOf = dateParam(p.get("asOf"), to);
  if (from > to) return bad("The start date is after the end date");
  switch (p.get("type")) {
    case "pl": return NextResponse.json(profitAndLoss(from, to));
    case "bs": return NextResponse.json(balanceSheet(asOf));
    case "tb": return NextResponse.json(trialBalance(asOf));
    case "cf": return NextResponse.json(cashFlow(from, to));
    case "aging": return NextResponse.json(payablesAging(asOf));
    case "customers": return NextResponse.json({ asOf, rows: partyBalances("customer", asOf) });
    case "vendors": return NextResponse.json({ asOf, rows: partyBalances("vendor", asOf) });
    case "ar": return NextResponse.json(receivablesAging(asOf));
    case "purchases": return NextResponse.json(purchasesSummary(from, to));
    case "gl": return NextResponse.json(generalLedger(from, to));
    default: return bad("Unknown report");
  }
}
