import { NextRequest, NextResponse } from "next/server";
import { mailboxes } from "@/lib/email-db";
import { myMailboxes, notFound, requireEmail, tellAboutMail } from "@/lib/email-api";
import { syncMailbox } from "@/lib/email-send";

/** Check for new mail now */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const id = (await params).id;
  const m = myMailboxes(g.user).find((x) => x.id === id);
  if (!m) return notFound();
  const r = await syncMailbox(m, tellAboutMail);
  return NextResponse.json({ ...r, mailbox: { lastSyncAt: mailboxes.get(id)?.lastSyncAt, syncError: mailboxes.get(id)?.syncError } });
}
