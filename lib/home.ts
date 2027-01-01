/**
 * The Core dashboard (suite home): one page with what matters across every app this person can open,
 * plus workspace health for admins. Each section is built only for apps that are licensed, switched on
 * and allowed for this person, using the same permission rules as the apps themselves.
 * Money: CRM lead values are rupees; invoice and accounts figures are paise.
 */
import db, { type PublicUser } from "@/lib/db";
import { canSeeLead, canSeeTask, seesAllLeads } from "@/lib/access";
import { appsForUser } from "@/lib/apps";
import { enabledModules, licenceState, seatLimit } from "@/lib/licence";
import { OPEN_LEAD_HEALTH, openLeadHealthParams } from "@/lib/pipeline-health";
import { buildStats } from "@/lib/stats";
import { getMetaConfig, getWAConfig } from "@/lib/config";
import { isMailConfigured } from "@/lib/mailer";
import { listBackups } from "@/lib/backup";
import { readUpdateStatus } from "@/lib/updater";
import { canUseTeamChat } from "@/lib/team-chat-access";
import { chatChannel, chatUnread } from "@/lib/team-chat-db";

export type Attention = { app: string; title: string; detail: string; href: string; tone: "red" | "amber" | "blue" | "green"; at?: string | null };

const safe = <T,>(f: () => T): T | null => { try { return f(); } catch (e) { console.warn("[home]", e instanceof Error ? e.message : e); return null; } };

function crmSection(u: PublicUser, attention: Attention[]) {
  const stages = db.stage.findManyWithLeads();
  const closed = new Set(stages.filter((s) => s.type === "won" || s.type === "lost").map((s) => s.id));
  const all = seesAllLeads(u);
  const open = stages.flatMap((s) => s.leads).filter((l) => !closed.has(l.stageId) && canSeeLead(u, l));
  // Admins and managers see the whole team's numbers; sales see their own leads (all they can see)
  const mine = open;
  const now = Date.now();
  const endOfDay = new Date(); endOfDay.setHours(23, 59, 59, 999);
  const fu = (l: { nextFollowUpAt?: string | null }) => l.nextFollowUpAt ?? null;
  const overdue = mine.filter((l) => fu(l) && Date.parse(fu(l)!) < now);
  const dueToday = mine.filter((l) => fu(l) && Date.parse(fu(l)!) >= now && Date.parse(fu(l)!) <= endOfDay.getTime());
  const untouched = mine.filter((l) => !(l as { firstResponseAt?: string | null }).firstResponseAt && now - Date.parse(l.createdAt) < 7 * 864e5);
  const idleIds = new Set(db.query<{ id: string }>(`${OPEN_LEAD_HEALTH} SELECT id FROM lead_health WHERE idle = 1`, ...openLeadHealthParams(now)).map((r) => r.id));
  const idle = mine.filter((l) => idleIds.has(l.id));
  const unread = db.conversation.findMany().filter((c) => c.unread > 0 && canSeeLead(u, c.lead)).length;
  const tasksDue = db.task.list({ status: "open" }).filter((t) => t.dueAt && Date.parse(t.dueAt) <= endOfDay.getTime() && canSeeTask(u, t) && (all ? t.assigneeId === u.id || !t.assigneeId : true)).length;
  const stats = safe(() => buildStats({ days: 30, owner: all ? "all" : "me", member: !all, meId: u.id, tzMin: 330, breakdown: "source" }));
  const unassigned = all ? open.filter((l) => !l.assignedTo).length : 0;

  for (const l of overdue.sort((a, b) => fu(a)!.localeCompare(fu(b)!)).slice(0, 4)) {
    attention.push({ app: "CRM", title: `Follow up with ${l.name}`, detail: `Was due ${new Date(fu(l)!).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`, href: `/crm/leads/${l.id}`, tone: "red", at: fu(l) });
  }
  if (idle.length) attention.push({ app: "CRM", title: `${idle.length} lead${idle.length === 1 ? " has" : "s have"} gone quiet`, detail: "No call, reply, task or note in 7+ days", href: "/crm/today", tone: "amber" });
  if (untouched.length) attention.push({ app: "CRM", title: `${untouched.length} new lead${untouched.length === 1 ? "" : "s"} not contacted yet`, detail: "Reply fast: speed wins deals", href: "/crm/today", tone: "blue" });
  if (unread) attention.push({ app: "WhatsApp", title: `${unread} unread WhatsApp chat${unread === 1 ? "" : "s"}`, detail: "Customers waiting for a reply", href: "/crm/inbox", tone: "green" });
  if (unassigned) attention.push({ app: "CRM", title: `${unassigned} open lead${unassigned === 1 ? " has" : "s have"} no owner`, detail: "Assign them so someone follows up", href: "/crm/pipeline", tone: "amber" });

  return {
    openLeads: open.length,
    pipelineValue: open.reduce((s, l) => s + (l.value || 0), 0),
    followUpsToday: dueToday.length, followUpsOverdue: overdue.length,
    tasksDue, untouched: untouched.length, idle: idle.length, unreadChats: unread, unassigned,
    newLeads30: stats?.kpis.cur.leads ?? null, won30: stats?.kpis.cur.won ?? null, wonValue30: stats?.kpis.cur.wonValue ?? null,
    winRate30: stats?.kpis.cur.winRate ?? null,
  };
}

async function invoiceSection(u: PublicUser, attention: Attention[]) {
  const { invoiceRole, canSeeInvoice } = await import("@/lib/invoice-api");
  const { dashboard } = await import("@/lib/invoice-db");
  const d = dashboard((r) => canSeeInvoice(u, r));
  const role = invoiceRole(u);
  for (const r of d.needsAttention.slice(0, 3)) {
    attention.push({ app: "Billing", title: `${r.number} is overdue`, detail: `${r.customerName} · ₹${((r.total - r.paid) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })} due`, href: `/invoicing/invoices/${r.id}`, tone: "red", at: r.dueDate });
  }
  if (d.drafts) attention.push({ app: "Billing", title: `${d.drafts} draft${d.drafts === 1 ? "" : "s"} not sent yet`, detail: "Finish and send them", href: "/invoicing/invoices", tone: "blue" });
  return {
    role, outstanding: d.outstanding, overdue: d.overdue, overdueCount: d.overdueCount, billedMonth: d.billedMonth, collectedMonth: d.collectedMonth,
    drafts: d.drafts, quotesOpen: d.quotesOpen, quotesOpenValue: d.quotesOpenValue,
  };
}

async function projectsSection(u: PublicUser, attention: Attention[]) {
  const { overview } = await import("@/lib/projects-db");
  const o = overview(u);
  for (const k of o.myOverdue.slice(0, 3)) attention.push({ app: "Projects", title: k.title, detail: `Task overdue since ${k.dueDate}`, href: k.projectId ? `/projects/p/${k.projectId}` : "/projects/tasks", tone: "red", at: k.dueDate });
  if (o.myToday.length) attention.push({ app: "Projects", title: `${o.myToday.length} task${o.myToday.length === 1 ? "" : "s"} due today`, detail: o.myToday.slice(0, 2).map((k) => k.title).join(", "), href: "/projects/tasks", tone: "blue" });
  return { activeProjects: o.activeProjects, retainers: o.retainers, myOverdue: o.myOverdue.length, myToday: o.myToday.length, teamOverdue: o.teamOverdue, hoursWeek: Math.round(o.minutesWeek / 6) / 10 };
}

async function accountsSection(u: PublicUser, attention: Attention[]) {
  const { accountsRole } = await import("@/lib/accounts-api");
  if (accountsRole(u) === "staff") return { limited: true as const };
  const { dashboard } = await import("@/lib/accounts-reports");
  const d = dashboard();
  const cash = d.money.filter((m) => m.sub !== "credit_card").reduce((s, m) => s + m.balance, 0);
  if (d.payables.count) attention.push({ app: "Accounts", title: `${d.payables.count} bill${d.payables.count === 1 ? "" : "s"} to pay`, detail: `₹${(d.payables.total / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })} owed to vendors`, href: "/accounts/bills", tone: "amber" });
  return { limited: false as const, cash, receivable: d.receivables.total, payable: d.payables.total, profitFy: d.profit, incomeFy: d.income, gstDue: d.gstDue, fy: d.fy };
}

async function inventorySection(u: PublicUser, attention: Attention[]) {
  const { inventoryRole, seesCost } = await import("@/lib/inventory-api");
  const { overview } = await import("@/lib/inventory-db");
  const o = overview();
  const role = inventoryRole(u);
  const exp = o.expiring.filter((b) => b.expired).length;
  if (o.expiring.length) attention.push({ app: "Inventory", title: exp ? `${exp} batch${exp === 1 ? " has" : "es have"} expired` : `${o.expiring.length} batch${o.expiring.length === 1 ? "" : "es"} expiring soon`, detail: o.expiring.slice(0, 3).map((b) => `${b.itemName} ${b.batchNo}`).join(", "), href: "/inventory#expiring", tone: exp ? "red" : "amber" });
  const { purchases } = await import("@/lib/inventory-purchase");
  const pc = purchases.counts();
  if (pc.late) attention.push({ app: "Inventory", title: `${pc.late} purchase order${pc.late === 1 ? " is" : "s are"} late`, detail: "Expected date has passed", href: "/inventory/purchases?status=open", tone: "amber" });
  if (o.lowCount) attention.push({ app: "Inventory", title: `${o.lowCount} item${o.lowCount === 1 ? " is" : "s are"} low on stock`, detail: o.low.slice(0, 3).map((i) => `${i.name} (${i.qty})`).join(", "), href: "/inventory/items?low=1", tone: o.low.some((i) => i.qty <= 0) ? "red" : "amber" });
  return { tracked: o.tracked, outOfStock: o.outOfStock, lowCount: o.lowCount, value: seesCost(role) ? o.value : null, locations: o.locations.length };
}

async function hrSection(u: PublicUser, attention: Attention[]) {
  const { hrRole } = await import("@/lib/hr-api");
  const { attendance, leave, punchDay, staff } = await import("@/lib/hr-db");
  if (hrRole(u) !== "manager") {
    // Staff see only their own punch
    const e = staff.byUser(u.id), a = e ? attendance.get(e.id, punchDay(e)) : null;
    return { manager: false as const, linked: !!e, inAt: a?.inAt ?? null, outAt: a?.outAt ?? null };
  }
  const { dayBoard } = await import("@/lib/hr-views");
  const c = dayBoard().counts, pending = leave.list({ status: "pending" }).length;
  if (pending) attention.push({ app: "HR", title: `${pending} leave request${pending === 1 ? "" : "s"} to decide`, detail: "Your staff are waiting for an answer", href: "/hr/leave", tone: "amber" });
  return { manager: true as const, total: c.total, in: c.in, late: c.late, leave: c.leave, absent: c.absent, pending };
}

async function emailSection(u: PublicUser, attention: Attention[]) {
  const { myMailboxes } = await import("@/lib/email-api");
  const { threads } = await import("@/lib/email-db");
  const boxes = myMailboxes(u).map((m) => m.id);
  const c = threads.counts(boxes, u.id);
  const unread = c.unread ?? 0;
  if (unread) attention.push({ app: "Email", title: `${unread} unread email${unread === 1 ? "" : "s"}`, detail: "In your team inbox", href: "/email", tone: "blue" });
  return { mailboxes: boxes.length, unread, open: c.open ?? 0, unassigned: c.unassigned ?? 0 };
}

async function calendarSection(u: PublicUser) {
  const { shapeOcc } = await import("@/lib/calendar-api");
  const { events, occurrencesOf } = await import("@/lib/calendar-db");
  const { todayIst } = await import("@/lib/calendar-time");
  const day = todayIst(), now = Date.now();
  // My own meetings today, except ones I said no to
  const items = events.inRange([u.id], day, day).flatMap((e) => occurrencesOf(e, day, day).map((o) => shapeOcc(u, e, o))).filter((i) => i.response !== "no");
  const next = items.filter((i) => !i.allDay && Date.parse(i.start) > now).sort((a, b) => a.start.localeCompare(b.start))[0];
  return { today: items.length, next: next ? { title: next.title, at: next.start } : null };
}

async function whatsappSection(attention: Attention[]) {
  const { broadcasts } = await import("@/lib/wa-marketing");
  const { periodStart, totals } = await import("@/lib/wa-overview");
  const wa = getWAConfig(), all = broadcasts.all(), t = totals(periodStart(30), Date.now());
  for (const b of all.filter((x) => x.status === "paused").slice(0, 2)) attention.push({ app: "WhatsApp", title: `${b.name} is paused`, detail: b.note ?? "Open it to carry on sending", href: `/whatsapp/broadcasts/${b.id}`, tone: "amber" });
  return { connected: !!(wa.phoneNumberId && wa.accessToken), sent30: t.sent, read30: t.read, replied30: t.replied, live: all.filter((b) => b.status === "sending" || b.status === "scheduled").length };
}

function adminSection() {
  const lic = licenceState();
  const seats = seatLimit();
  const users = db.user.findAll();
  const wa = getWAConfig();
  const meta = getMetaConfig();
  const backups = safe(() => listBackups()) ?? [];
  const upd = safe(() => readUpdateStatus());
  return {
    licence: { status: lic.status, message: lic.verifyWarning ?? lic.message, client: lic.licence?.client ?? null, expires: lic.licence?.expires ?? null, daysLeft: lic.daysLeft, apps: lic.allowed },
    team: { active: users.filter((x) => x.active).length, total: users.length, admins: users.filter((x) => x.active && x.role === "admin").length, seatLimit: seats.limit },
    connections: [
      { id: "whatsapp", label: "WhatsApp", ok: !!(wa.phoneNumberId && wa.accessToken), href: "/settings#whatsapp" },
      { id: "email", label: "Email", ok: isMailConfigured(), href: "/settings#notifications" },
      { id: "meta", label: "Meta lead forms", ok: !!(meta.accessToken || db.settings.get("meta.leadsToken")), href: "/settings#meta" },
    ],
    backup: backups[0] ? { at: backups[0].createdAt, count: backups.length } : null,
    update: upd?.installed ? { current: upd.current, behind: upd.behind, state: upd.state } : null,
  };
}

export async function buildHome(u: PublicUser) {
  const modules = enabledModules();
  const apps = appsForUser(modules, u).map((a) => a.id);
  const attention: Attention[] = [];
  const has = (id: string) => apps.includes(id as never);

  const [crm, invoice, projects, accounts, inventory, hr, email, calendar, whatsapp] = await Promise.all([
    has("crm") ? Promise.resolve(safe(() => crmSection(u, attention))) : null,
    has("invoice") ? invoiceSection(u, attention).catch(() => null) : null,
    has("projects") ? projectsSection(u, attention).catch(() => null) : null,
    has("accounts") ? accountsSection(u, attention).catch(() => null) : null,
    has("inventory") ? inventorySection(u, attention).catch(() => null) : null,
    has("hr") ? hrSection(u, attention).catch(() => null) : null,
    has("email") ? emailSection(u, attention).catch(() => null) : null,
    has("calendar") ? calendarSection(u).catch(() => null) : null,
    has("whatsapp") ? whatsappSection(attention).catch(() => null) : null,
  ]);

  // Team Chat unread (team room + direct chats)
  let chatUnreadCount = 0;
  if (canUseTeamChat(u, modules)) {
    const peers = db.user.findAll().filter((p) => p.active && p.id !== u.id).map((p) => p.id);
    chatUnreadCount = safe(() => chatUnread(u.id, ["", ...peers].map((p) => chatChannel(u.id, p))).reduce((s, n) => s + n, 0)) ?? 0;
    if (chatUnreadCount) attention.push({ app: "Team Chat", title: `${chatUnreadCount} unread team message${chatUnreadCount === 1 ? "" : "s"}`, detail: "From your teammates", href: "/team-chat", tone: "blue" });
  }

  const order = { red: 0, amber: 1, blue: 2, green: 3 } as const;
  attention.sort((a, b) => order[a.tone] - order[b.tone]);

  return {
    me: { id: u.id, name: u.name, role: u.role },
    apps,
    crm, invoice, projects, accounts, inventory, hr, email, calendar, whatsapp,
    chatUnread: chatUnreadCount,
    attention: attention.slice(0, 12),
    notifications: db.notification.list(u.id, 30).map((n) => ({ id: n.id, title: n.title, body: n.body, url: n.url, at: n.createdAt, read: !!n.readAt })),
    admin: u.role === "admin" ? adminSection() : null,
  };
}
export type HomeData = Awaited<ReturnType<typeof buildHome>>;
