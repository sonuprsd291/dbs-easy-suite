// Runs once when the server starts: background checks for due tasks and automations.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { remindDueTasks } = await import("@/lib/notifications");
  const tick = () => remindDueTasks().catch((e) => console.warn("[tasks] reminder check failed:", e));
  setTimeout(tick, 15_000);
  setInterval(tick, 60_000).unref();

  // Automations: look for new events (new leads, stage moves, idle leads, overdue tasks) every 30 seconds
  const { runAutomations } = await import("@/lib/automations");
  const auto = () => runAutomations().catch((e) => console.warn("[automations] run failed:", e));
  setTimeout(auto, 20_000);
  setInterval(auto, 30_000).unref();
}
