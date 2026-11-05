import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import db from "@/lib/db";
import { canSeeConversation } from "@/lib/access";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const leadId = req.nextUrl.searchParams.get("leadId") ?? undefined;
  const conversations = db.conversation.findMany({ leadId }).filter((c) => canSeeConversation(auth.user, c));
  return NextResponse.json(conversations);
}
