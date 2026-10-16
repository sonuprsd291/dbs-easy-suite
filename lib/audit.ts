import db from "@/lib/db";

/** Record who did what. Never throws. */
export function audit(userId: string | null, action: string, detail?: string) {
  try { db.auditLog.add(userId, action, detail); } catch (e) { console.warn("[audit]", e); }
}
