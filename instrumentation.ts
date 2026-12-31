// Runs once when the server starts: background checks for due tasks and automations.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Moving a CRM install onto the suite: import its data once, before anything else runs
  try { (await import("@/lib/crm-import")).importOnStartup(); } catch (e) { console.error("[move-from-crm]", e); }
  const { backfillLicenceRevocations, enabledModules, isIssuer, LICENCE_STATUS_INTERVAL_MS, refreshLicenceStatus } = await import("@/lib/licence");
  if (isIssuer()) {
    backfillLicenceRevocations();
  } else {
    const checkLicence = () => refreshLicenceStatus().catch((e) => console.warn("[licence] status check failed:", e));
    void checkLicence();
    setInterval(checkLicence, LICENCE_STATUS_INTERVAL_MS).unref();
  }
  const { remindDueTasks } = await import("@/lib/notifications");
  const tick = () => Promise.resolve().then(() => {
    if (enabledModules().includes("crm")) return remindDueTasks();
  }).catch((e) => console.warn("[tasks] reminder check failed:", e));
  setTimeout(tick, 15_000);
  setInterval(tick, 60_000).unref();

  // Admins see newly overdue follow-ups and open leads with no human activity for seven days.
  const pipelineAlerts = () => Promise.resolve().then(() => {
    if (enabledModules().includes("crm")) return import("@/lib/pipeline-alerts").then((m) => m.alertAdminsAboutPipeline());
  }).catch((e) => console.warn("[pipeline] alert check failed:", e));
  setTimeout(pipelineAlerts, 30_000);
  setInterval(pipelineAlerts, 5 * 60_000).unref();

  // Invoicing: recurring invoices (made and sent from 9 am team time)
  const recurringRun = () => Promise.resolve().then(() => {
    if (enabledModules().includes("invoice")) return import("@/lib/invoice-recurring").then((m) => m.runRecurringInvoices());
  }).catch((e) => console.warn("[recurring] run failed:", e));
  setTimeout(recurringRun, 40_000);
  setInterval(recurringRun, 60_000).unref();

  // Accounts: keep the books in step with Invoicing (only when Accounts is switched on)
  const books = () => Promise.resolve().then(async () => {
    const { syncSales } = await import("@/lib/accounts-db");
    if (enabledModules().includes("accounts")) syncSales(true);
  }).catch((e) => console.warn("[accounts] sync failed:", e));
  setTimeout(books, 45_000);
  setInterval(books, 60_000).unref();

  // Projects: task reminders and due tomorrow / today / overdue notices
  const projects = () => Promise.resolve().then(() => {
    if (enabledModules().includes("projects")) return import("@/lib/projects-events").then((m) => m.runProjectReminders());
  }).catch((e) => console.warn("[projects] reminders failed:", e));
  setTimeout(projects, 30_000);
  setInterval(projects, 60_000).unref();

  // Morning and evening summaries (once per person per day, in the team timezone)
  const digest = () => Promise.resolve().then(() => {
    if (enabledModules().includes("crm")) return import("@/lib/game").then((m) => m.sendDigests());
  }).catch((e) => console.warn("[digest] failed:", e));
  setTimeout(digest, 45_000);
  setInterval(digest, 60_000).unref();

  // Weekly AI sales insights: Monday mornings (India time), when AI is set up
  const insights = () => Promise.resolve().then(() => {
    if (enabledModules().includes("crm")) return import("@/lib/lead-insights").then((m) => m.weeklyInsightsDue());
  }).catch((e) => console.warn("[insights] failed:", e));
  setInterval(insights, 30 * 60_000).unref();

  // Daily follow-ups: messages for overdue leads, quotes and invoices, written each morning for people to check and send
  const followUps = () => Promise.resolve().then(() => {
    if (enabledModules().some((m) => m === "crm" || m === "invoice")) return import("@/lib/followups").then((m) => m.morningDrafts());
  }).catch((e) => console.warn("[followups] failed:", e));
  setTimeout(followUps, 90_000);
  setInterval(followUps, 10 * 60_000).unref();

  // Automations: look for new events (new leads, stage moves, idle leads, overdue tasks) every 30 seconds
  const { runAutomations } = await import("@/lib/automations");
  const auto = () => Promise.resolve().then(() => {
    if (enabledModules().includes("crm")) return runAutomations();
  }).catch((e) => console.warn("[automations] run failed:", e));
  setTimeout(auto, 20_000);
  setInterval(auto, 30_000).unref();

  // Inventory: invoices and repair parts take stock out; stock movements post to Accounts
  const links = () => Promise.resolve().then(async () => { if (enabledModules().includes("inventory")) return (await import("@/lib/inventory-links")).runInventoryLinks(); }).catch((e) => console.warn("[inventory] links failed:", e));
  setTimeout(links, 25_000);
  setInterval(links, 60_000).unref();

  // Bottling Plant pack: stock badges, pending approvals, orders due, the owner's 8 pm summary
  const plant = () => Promise.resolve().then(async () => { if (enabledModules().includes("bottling")) return (await import("@/lib/packs/bottling/alerts")).runPlantAlerts(); }).catch((e) => console.warn("[bottling] alerts failed:", e));
  setTimeout(plant, 90_000);
  setInterval(plant, 10 * 60_000).unref();

  // Inventory: tell managers about batches about to expire (each batch once)
  const expiry = () => Promise.resolve().then(async () => { if (enabledModules().includes("inventory")) return (await import("@/lib/inventory-api")).runExpiryAlerts(); }).catch((e) => console.warn("[inventory] expiry alerts failed:", e));
  setTimeout(expiry, 60_000);
  setInterval(expiry, 60 * 60_000).unref();

  // WhatsApp question flow: nudge chats waiting on an answer
  const { runFlowNudges } = await import("@/lib/wa-flow");
  const nudge = () => Promise.resolve().then(() => { if (enabledModules().includes("crm")) return runFlowNudges(); }).catch((e) => console.warn("[wa-flow] nudges failed:", e));
  setInterval(nudge, 60_000).unref();
  // Repair pack: retry WhatsApp PDFs and send paid invoices
  const docs = () => Promise.resolve().then(async () => { if (enabledModules().includes("repair")) return (await import("@/lib/packs/repair/docs")).runDocQueue(); }).catch((e) => console.warn("[repair-docs] failed:", e));
  setInterval(docs, 60_000).unref();
  // Repair pack: customer messages wait ~45 s so a customer's items changing together get one message
  const outbox = () => Promise.resolve().then(async () => { if (enabledModules().includes("repair")) return (await import("@/lib/packs/repair/service")).flushOutbox(); }).catch((e) => console.warn("[repair-outbox] failed:", e));
  setInterval(outbox, 15_000).unref();

  // Email: read connected mailboxes, send campaign batches, start and send automated emails
  const email = () => Promise.resolve().then(async () => { if (enabledModules().includes("email")) return (await import("@/lib/email-api")).runEmail(); }).catch((e) => console.warn("[email] run failed:", e));
  setTimeout(email, 35_000);
  setInterval(email, 60_000).unref();

  // WhatsApp app: start broadcasts at their time, and carry on after a restart or quiet hours; start and send automated messages
  const waMkt = () => Promise.resolve().then(async () => { if (enabledModules().includes("whatsapp")) { (await import("@/lib/wa-marketing")).runWaMarketing(); await (await import("@/lib/wa-sequences")).runWaSequences(); } }).catch((e) => console.warn("[whatsapp-marketing] run failed:", e));
  setTimeout(waMkt, 45_000);
  setInterval(waMkt, 60_000).unref();

  // Email and WhatsApp together: a series that ended unanswered carries on in the other app
  const journeys = () => Promise.resolve().then(async () => { const on = enabledModules() as string[]; if (on.includes("email") && on.includes("whatsapp")) (await import("@/lib/marketing/journeys")).runJourneys(); }).catch((e) => console.warn("[journeys] run failed:", e));
  setTimeout(journeys, 55_000);
  setInterval(journeys, 60_000).unref();

  // Calendar: reminders before meetings (each time once)
  const cal = () => Promise.resolve().then(async () => { if (enabledModules().includes("calendar")) return (await import("@/lib/calendar-api")).runCalendarReminders(); }).catch((e) => console.warn("[calendar] reminders failed:", e));
  setTimeout(cal, 40_000);
  setInterval(cal, 60_000).unref();

  // Invoicing and Core (cross-app) automations: their own engine, same 30-second rhythm
  const { runSuiteAutomations } = await import("@/lib/suite-automations");
  const suite = () => runSuiteAutomations().catch((e) => console.warn("[suite-automations] run failed:", e));
  setTimeout(suite, 25_000);
  setInterval(suite, 30_000).unref();

  // Nightly database backup (kept for 14 days); also prune old audit rows
  const { backupIfDue } = await import("@/lib/backup");
  const bk = () => backupIfDue().then(() => import("@/lib/audit")).then(async () => (await import("@/lib/db")).default.auditLog.prune()).catch((e) => console.warn("[backup] failed:", e));
  setTimeout(bk, 60_000);
  setInterval(bk, 3_600_000).unref();

  // WhatsApp connected with "Continue with Facebook": renew its 60-day token every 30 days (checked every 6 hours)
  const waRenew = () => import("@/lib/connect").then((m) => m.renewWhatsAppToken())
    .then((r) => { if (r === "renewed") console.log("[whatsapp] token renewed"); })
    .catch((e) => console.warn("[whatsapp] token renewal failed:", e instanceof Error ? e.message : e));
  setTimeout(waRenew, 90_000);
  setInterval(waRenew, 6 * 3_600_000).unref();

  // Meta Instant Forms safety net: every 6 hours, import any leads the webhook missed
  const sync = async () => {
    if (!enabledModules().includes("crm")) return;
    const { getSetting } = await import("@/lib/config");
    if (!getSetting("meta.pageId", "META_PAGE_ID")) return;
    const { syncMissedLeads } = await import("@/lib/meta-leads");
    const r = await syncMissedLeads(3);
    if (r.created) console.log(`[meta-sync] recovered ${r.created} missed leads`);
  };
  setTimeout(() => sync().catch((e) => console.warn("[meta-sync]", e instanceof Error ? e.message : e)), 120_000);
  setInterval(() => sync().catch((e) => console.warn("[meta-sync]", e instanceof Error ? e.message : e)), 6 * 3_600_000).unref();
}
