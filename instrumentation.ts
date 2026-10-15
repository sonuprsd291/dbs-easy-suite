// Runs once when the server starts: a once-a-minute check for tasks that have come due.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { remindDueTasks } = await import("@/lib/notifications");
  const tick = () => remindDueTasks().catch((e) => console.warn("[tasks] reminder check failed:", e));
  setTimeout(tick, 15_000);
  setInterval(tick, 60_000).unref();
}
