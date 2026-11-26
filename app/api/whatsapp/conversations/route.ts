import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import db from "@/lib/db";
import { canSeeConversation } from "@/lib/access";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const leadId = req.nextUrl.searchParams.get("leadId") ?? undefined;
  if (leadId) return NextResponse.json(db.conversation.findMany({ leadId }).filter((c) => canSeeConversation(auth.user, c)));
  // The inbox polls this every few seconds. A cheap fingerprint first: if nothing changed, answer with no body.
  const [f] = db.query<{ n: number; t: string | null; u: number; l: string | null }>(
    "SELECT COUNT(*) AS n, MAX(updatedAt) AS t, COALESCE(SUM(unread), 0) AS u, (SELECT MAX(updatedAt) || COUNT(*) FROM Lead) AS l FROM Conversation");
  const version = `${auth.user.id}|${f?.n}|${f?.t}|${f?.u}|${f?.l}`;
  if (req.headers.get("x-list-version") === version) return new NextResponse(null, { status: 204, headers: { "x-list-version": version } });
  // Small rows: no full lead records, short previews
  return NextResponse.json(db.conversation.listForInbox().filter((c) => canSeeConversation(auth.user, c)), { headers: { "x-list-version": version } });
}
