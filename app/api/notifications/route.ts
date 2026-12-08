import { NextRequest, NextResponse } from "next/server";
import db, { getDb } from "@/lib/db";
import { businessToday } from "@/lib/business-date";
import { requireUser } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  // Tasks: my open ones due today (India time) or overdue, for the number on Tasks in the menu
  const endOfToday = new Date(`${businessToday()}T23:59:59.999+05:30`).toISOString();
  const tasks = (getDb().prepare("SELECT COUNT(*) AS n FROM Task WHERE done = 0 AND assigneeId = ? AND dueAt IS NOT NULL AND dueAt <= ?").get(auth.user.id, endOfToday) as { n: number }).n;
  return NextResponse.json({ items: db.notification.list(auth.user.id), unread: db.notification.unreadCount(auth.user.id), badges: { ...db.notification.unreadByKind(auth.user.id), tasks } });
}

/** Marks one notification (or all, when no id is sent) as read. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await req.json().catch(() => ({}));
  db.notification.markRead(auth.user.id, typeof id === "string" ? id : undefined);
  return NextResponse.json({ ok: true, unread: db.notification.unreadCount(auth.user.id) });
}
