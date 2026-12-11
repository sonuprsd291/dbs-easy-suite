import { NextRequest, NextResponse } from "next/server";
import { getBrand } from "@/lib/config";
import { getByToken } from "@/lib/invoice-db";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { invoiceModuleOn } from "@/lib/invoice-api";

type Ctx = { params: Promise<{ token: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  if (!invoiceModuleOn()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const inv = getByToken((await params).token);
  if (!inv || inv.status === "draft") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const pdf = await renderInvoicePdf(inv, { color: getBrand().color });
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${req.nextUrl.searchParams.get("download") ? "attachment" : "inline"}; filename="${inv.number.replace(/[^\w.-]+/g, "-")}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
