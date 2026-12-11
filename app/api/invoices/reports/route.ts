import { NextRequest, NextResponse, connection } from "next/server";
import { requireInvoiceUser, invoiceRole } from "@/lib/invoice-api";
import { stateName } from "@/lib/gst";
import { REPORT_SECTIONS, gstReport, reportCsv, type ReportSection } from "@/lib/invoice-reports";

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));

/** ?from=&to= (yyyy-mm-dd) → the GST summary as JSON; add &format=csv&section=register|b2b|b2cl|b2cs|hsn|docs|advances for a download. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  // Sales only work with quotes, so they don't see sales figures
  if (invoiceRole(auth.user) === "sales") return NextResponse.json({ error: "Reports are for accountants and admins" }, { status: 403 });
  const q = req.nextUrl.searchParams;
  const from = q.get("from"), to = q.get("to");
  if (!isDate(from) || !isDate(to) || from > to) return NextResponse.json({ error: "Choose a valid date range" }, { status: 400 });
  const report = gstReport(from, to);
  if (q.get("format") !== "csv") return NextResponse.json(report, { headers: { "Cache-Control": "private, no-store" } });
  const section = q.get("section") as ReportSection;
  if (!REPORT_SECTIONS.includes(section)) return NextResponse.json({ error: "Unknown section" }, { status: 400 });
  // Leading BOM so Excel opens ₹ and Indian names correctly
  return new NextResponse("﻿" + reportCsv(report, section, stateName), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gst-${section}-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
