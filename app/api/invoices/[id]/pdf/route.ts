import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice } from "@/lib/invoice-api";
import { getBrand } from "@/lib/config";
import { getInvoice } from "@/lib/invoice-db";
import { renderInvoicePdf } from "@/lib/invoice-pdf";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const inv = getInvoice((await params).id);
  if (!inv || !canSeeInvoice(auth.user, inv)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const pdf = await renderInvoicePdf(inv, { color: getBrand().color });
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${req.nextUrl.searchParams.get("download") ? "attachment" : "inline"}; filename="${inv.number.replace(/[^\w.-]+/g, "-")}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
