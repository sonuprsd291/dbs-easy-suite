import db from "@/lib/db";
import { isIssuer } from "./licence";

/** Record who did what. Never throws. */
export function audit(userId: string | null, action: string, detail?: string) {
  try { db.auditLog.add(userId, action, detail); } catch (e) { console.warn("[audit]", e); }
}

/** Licence entries name the issuer's clients, so on the issuer's install only its Owner sees them. */
export function visibleEntries<T extends { action: string }>(rows: T[], viewer: { isOwner?: number }): T[] {
  return !isIssuer() || viewer.isOwner ? rows : rows.filter((r) => !r.action.startsWith("licence."));
}
