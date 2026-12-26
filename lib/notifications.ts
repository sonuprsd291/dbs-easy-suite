import webpush from "web-push";
import db from "@/lib/db";
import { featureOn } from "@/lib/features";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { pushIcons } from "@/lib/brand-icon";
import { ensurePushKeys, getPushConfig } from "@/lib/config";

export type NotifyInput = { kind: "lead" | "message" | "social" | "assigned" | "task" | "team-chat" | "stock" | "email" | "calendar" | "system"; title: string; body?: string; url?: string; group?: string };

/** Who should hear about a lead: its owner if it has one, otherwise the admins (members only see their own leads). */
export function leadAudience(lead: { assignedTo?: string | null; branchId?: string | null; coOwners?: string | null }): string[] | "all" {
  if (lead.assignedTo) {
    // Extra owners hear about it too, when that feature is on
    let extra: string[] = [];
    try { const a = lead.coOwners && featureOn("multiOwner") ? JSON.parse(lead.coOwners) : []; if (Array.isArray(a)) extra = a.map(String); } catch { /* bad JSON */ }
    return [...new Set([lead.assignedTo, ...extra])];
  }
  // No owner but in a branch: that branch's team
  if (lead.branchId) {
    try {
      const row = db.query<{ members: string }>("SELECT members FROM Branch WHERE id = ?", lead.branchId)[0];
      const m = JSON.parse(row?.members ?? "[]");
      if (Array.isArray(m) && m.length) return m.map(String);
    } catch { /* no branches table yet */ }
  }
  return db.user.findAll().filter((u) => u.active && u.role === "admin").map((u) => u.id);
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
    await pushToUsers(ids, { title: n.title, body: n.body ?? "", url: n.url ?? "/", kind: n.kind });
  } catch (err) {
    console.warn("[notify] failed:", err instanceof Error ? err.message : err);
  }
}

export type PushResult = { device: string; ok: boolean; status?: number; error?: string };

/** Sends a push to every device of these people and says what happened on each. Dead devices are cleaned up. */
export async function pushToUsers(userIds: string[], msg: { title: string; body: string; url: string; kind: string }): Promise<PushResult[]> {
  ensurePushKeys();
  const cfg = getPushConfig();
  if (!cfg.publicKey || !cfg.privateKey) return [];
  // the contact must be a mailto: or https: URL, or sending throws before anything leaves the server
  const raw = (cfg.email || "").trim();
  const subject = /^(mailto:|https?:\/\/)/i.test(raw) ? raw : raw.includes("@") ? `mailto:${raw}` : "mailto:admin@example.com";
  webpush.setVapidDetails(subject, cfg.publicKey, cfg.privateKey);
  const payload = JSON.stringify({ ...msg, ...pushIcons(msg.url) });
  return Promise.all(
    db.pushSubscription.findForUsers(userIds).filter((sub) => isPushEndpoint(sub.endpoint)).map(async (sub): Promise<PushResult> => {
      const device = (() => { try { return new URL(sub.endpoint).hostname; } catch { return "device"; } })();
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 3600, urgency: "high" });
        return { device, ok: true };
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 410 || status === 404) db.pushSubscription.delete(sub.endpoint);
        else console.warn("[push] send failed:", status, err instanceof Error ? err.message : err);
        return { device, ok: false, status, error: (err as { body?: string })?.body?.slice(0, 160) || (err instanceof Error ? err.message : "failed") };
      }
    })
  );
}

/** Tells each assignee about open tasks that have come due. Called every minute by instrumentation.ts. */
export async function remindDueTasks() {
  // Follow-ups: tell the owner (or the admins, if nobody owns the lead) when the time arrives
  for (const l of db.lead.dueFollowUps(new Date().toISOString())) {
    db.lead.markFollowUpReminded(l.id);
    await notify(leadAudience(l), {
      kind: "task", title: "Follow-up due", body: `${l.name}${l.company ? ` · ${l.company}` : ""}`, url: `/crm/leads/${l.id}`,
    });
  }
  for (const t of db.task.dueUnreminded(new Date().toISOString())) {
    db.task.markReminded(t.id);
    // Nobody assigned: tell whoever owns the lead (or the admins), never every member. Members can't open other people's leads.
    const lead = t.leadId ? db.lead.findById(t.leadId) : null;
    const to: string[] | "all" = t.assigneeId ? [t.assigneeId] : leadAudience(lead ?? {});
    await notify(to, {
      kind: "task",
      title: "Task due",
      body: `${t.title}${t.leadName ? ` · ${t.leadName}` : ""}`,
      url: t.leadId ? `/crm/leads/${t.leadId}` : "/crm/tasks",
    });
  }
}
