import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { publicMailbox } from "@/lib/email-db";
import { bad, requireEmail } from "@/lib/email-api";
import { linkCoreMailbox } from "@/lib/email-core";

/** Adds the email set up in Settings → Email as a mailbox, with the same login */
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const r = await linkCoreMailbox();
  if (r.error || !r.mailbox) return bad(r.error ?? "Couldn't add it");
  audit(g.user.id, "email.mailbox.add", `${r.mailbox.address} (from Settings → Email)`);
  return NextResponse.json({ mailbox: publicMailbox(r.mailbox), readError: r.readError ?? null }, { status: 201 });
}
