import { NextRequest, NextResponse } from "next/server";
import { mailboxes } from "@/lib/email-db";
import { notFound, requireEmail } from "@/lib/email-api";
import { checkDomain } from "@/lib/email-domain";

/** The mailbox's domain: are SPF, DKIM and DMARC set up? */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const m = mailboxes.get((await params).id);
  if (!m) return notFound();
  return NextResponse.json(await checkDomain(m.address, m.smtpHost));
}
