/** What starts an automated message by itself, on any channel: who a trigger has picked up since it was last looked at. */
import { getDb } from "@/lib/db";
import { appUrl } from "@/lib/app-url";
import { businessToday } from "@/lib/business-date";
import { enabledModules } from "@/lib/licence";

export type EventType = "lead_created" | "lead_stage" | "contact_label" | "invoice_sent" | "invoice_overdue";
export type Started = { email: string | null; phone: string | null; name: string | null; company?: string | null; contactId?: string | null; leadId?: string | null; invoiceId?: string | null };
const EVENTS: readonly string[] = ["lead_created", "lead_stage", "contact_label", "invoice_sent", "invoice_overdue"];

/** People since `since` (up to `nowIso`), and where to look from next time. People without an address are included: each channel skips its own. */
export function triggered(t: { type: string; value?: string | null }, since: string, nowIso: string): { people: Started[]; next: string } {
  const mods = enabledModules() as string[], crm = mods.includes("crm"), billing = mods.includes("invoice"), d = getDb();
  const next = t.type === "invoice_overdue" ? `${businessToday()}T00:00:00.000Z` : nowIso;
  let people: Started[] = [];
  if (!EVENTS.includes(t.type)) return { people, next };
  if (t.type === "lead_created" && crm)
    people = d.prepare("SELECT email, phone, name, company, contactId, id AS leadId FROM Lead WHERE createdAt > ? AND createdAt <= ? AND isDemo = 0").all(since, nowIso) as Started[];
  else if (t.type === "lead_stage" && crm)
    people = d.prepare("SELECT email, phone, name, company, contactId, id AS leadId FROM Lead WHERE stageId = ? AND stageChangedAt > ? AND stageChangedAt <= ? AND isDemo = 0").all(t.value, since, nowIso) as Started[];
  else if (t.type === "contact_label")
    people = (d.prepare("SELECT email, phone, name, company, id AS contactId, labels FROM Contact WHERE updatedAt > ? AND updatedAt <= ?").all(since, nowIso) as (Started & { labels: string | null })[])
      .filter((c) => { try { return (JSON.parse(c.labels || "[]") as string[]).some((l) => l.toLowerCase() === (t.value ?? "").toLowerCase()); } catch { return false; } });
  else if (t.type === "invoice_sent" && billing)
    people = d.prepare("SELECT customerEmail AS email, customerPhone AS phone, customerName AS name, contactId, leadId, id AS invoiceId FROM Invoice WHERE type = 'invoice' AND sentAt > ? AND sentAt <= ?").all(since, nowIso) as Started[];
  else if (t.type === "invoice_overdue" && billing)
    // Became overdue since the last look: due date passed, still owing
    people = d.prepare("SELECT customerEmail AS email, customerPhone AS phone, customerName AS name, contactId, leadId, id AS invoiceId FROM Invoice WHERE type = 'invoice' AND status IN ('sent','partial','overdue') AND paid < total AND dueDate >= ? AND dueDate < ? AND archivedAt IS NULL").all(since.slice(0, 10), businessToday()) as Started[];
  return { people, next };
}

/** The invoice that started it no longer needs chasing: paid, cancelled or deleted */
export function invoiceSettled(id: string): boolean {
  try {
    const inv = getDb().prepare("SELECT paid, total, status FROM Invoice WHERE id = ?").get(id) as { paid: number; total: number; status: string } | undefined;
    return !inv || inv.paid >= inv.total || inv.status === "cancelled";
  } catch { return false; /* no billing */ }
}

/** {{invoice_number}}, {{amount_due}}, {{due_date}}, {{invoice_link}} for messages an invoice started */
export function invoiceValues(id: string | null): Record<string, string> {
  if (!id) return {};
  try {
    const inv = getDb().prepare("SELECT number, total, paid, dueDate, publicToken FROM Invoice WHERE id = ?").get(id) as { number: string; total: number; paid: number; dueDate: string | null; publicToken: string } | undefined;
    if (!inv) return {};
    const due = Math.max(0, inv.total - inv.paid) / 100;
    return {
      invoice_number: inv.number, amount_due: `₹${due.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
      due_date: inv.dueDate ? new Date(inv.dueDate + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "",
      invoice_link: `${appUrl()}/i/${inv.publicToken}`,
    };
  } catch { return {}; }
}
