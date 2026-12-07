import { NextRequest, NextResponse } from "next/server";
import { visibleLead } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { leadDocuments } from "@/lib/lead-documents";

type Ctx = { params: Promise<{ id: string }> };

/** The PDFs made for this lead (quotes, invoices, device receipts), always the current version. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  return NextResponse.json(leadDocuments(auth.user, id));
}
