import { NextRequest, NextResponse } from "next/server";
import { requireInvoiceUser, canSeeInvoice, logOnLead } from "@/lib/invoice-api";
import { audit } from "@/lib/audit";
import { convertQuote, getInvoice } from "@/lib/invoice-db";

type Ctx = { params: Promise<{ id: string }> };

/** Quote -> draft invoice. Safe to call twice: returns the invoice made the first time. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = requireInvoiceUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const q = getInvoice(id);
  if (!q || !canSeeInvoice(auth.user, q)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (q.type !== "quote" && q.type !== "proforma") return NextResponse.json({ error: "Only a quote or proforma can be converted" }, { status: 400 });
  const inv = convertQuote(id, auth.user.id);
  if (!inv) return NextResponse.json({ error: "Could not convert" }, { status: 500 });
  audit(auth.user.id, `${q.type}.convert`, `${q.number} → ${inv.number}`);
  logOnLead(q, auth.user.id, `turned into invoice ${inv.number}`);
  return NextResponse.json(inv, { status: 201 });
}
