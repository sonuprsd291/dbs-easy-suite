import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ items: db.notification.list(auth.user.id), unread: db.notification.unreadCount(auth.user.id), badges: db.notification.unreadByKind(auth.user.id) });
}

/** Marks one notification (or all, when no id is sent) as read. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await req.json().catch(() => ({}));
  db.notification.markRead(auth.user.id, typeof id === "string" ? id : undefined);
  return NextResponse.json({ ok: true, unread: db.notification.unreadCount(auth.user.id) });
}
