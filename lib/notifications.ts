import webpush from "web-push";
import db from "@/lib/db";
import { ensurePushKeys, getPushConfig } from "@/lib/config";

export type NotifyInput = { kind: "lead" | "message" | "assigned" | "task"; title: string; body?: string; url?: string };

/** Who should hear about a lead: its owner if it has one, otherwise the admins (members only see their own leads). */
export function leadAudience(lead: { assignedTo?: string | null }): string[] | "all" {
  return lead.assignedTo ? [lead.assignedTo] : db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
}

/**
 * Adds an item to people's in-app bell and sends a push to their devices.
 * `exceptUserId` skips the person who caused the event. Never throws.
 */
export async function notify(to: string[] | "all", n: NotifyInput, exceptUserId?: string | null) {
  try {
    const active = db.user.findAll().filter((u) => u.active).map((u) => u.id);
    const ids = (to === "all" ? active : to.filter((id) => active.includes(id))).filter((id) => id !== exceptUserId);
    if (ids.length === 0) return;
    for (const id of ids) db.notification.add(id, n);

    ensurePushKeys();
    const cfg = getPushConfig();
    if (!cfg.publicKey || !cfg.privateKey) return;
    webpush.setVapidDetails(cfg.email || "mailto:admin@example.com", cfg.publicKey, cfg.privateKey);
    const payload = JSON.stringify({ title: n.title, body: n.body ?? "", url: n.url ?? "/" });
    await Promise.allSettled(
      db.pushSubscription.findForUsers(ids).map(async (sub) => {
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
        } catch (err) {
          const status = (err as { statusCode?: number })?.statusCode;
          if (status === 410 || status === 404) db.pushSubscription.delete(sub.endpoint);
          else console.warn("[push] send failed:", err);
        }
      })
    );
  } catch (err) {
    console.warn("[notify] failed:", err instanceof Error ? err.message : err);
  }
}

/** Tells each assignee about open tasks that have come due. Called every minute by instrumentation.ts. */
export async function remindDueTasks() {
  // Follow-ups: tell the owner (or the admins, if nobody owns the lead) when the time arrives
  for (const l of db.lead.dueFollowUps(new Date().toISOString())) {
    db.lead.markFollowUpReminded(l.id);
    await notify(leadAudience(l), {
      kind: "task", title: "Follow-up due", body: `${l.name}${l.company ? ` · ${l.company}` : ""}`, url: `/leads/${l.id}`,
    });
  }
  for (const t of db.task.dueUnreminded(new Date().toISOString())) {
    db.task.markReminded(t.id);
    const to: string[] | "all" = t.assigneeId ? [t.assigneeId] : "all";
    await notify(to, {
      kind: "task",
      title: "Task due",
      body: `${t.title}${t.leadName ? ` · ${t.leadName}` : ""}`,
      url: t.leadId ? `/leads/${t.leadId}` : "/tasks",
    });
  }
}
