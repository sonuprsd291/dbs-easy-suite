import fs from "fs";
import path from "path";

const DIR = process.env.UPDATES_DIR || "/updates";

export type UpdateStatus = {
  installed: boolean; // the host updater has reported in recently
  state: "idle" | "queued" | "updating" | "done" | "failed"; // queued: "Update now" pressed, the server picks it up within a minute
  message: string; current: string; currentSubject: string; behind: number; changes: string[]; checkedAt: string | null;
};

const EMPTY: UpdateStatus = { installed: false, state: "idle", message: "", current: "", currentSubject: "", behind: 0, changes: [], checkedAt: null };

export function readUpdateStatus(): UpdateStatus {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(DIR, "status.json"), "utf8"));
    const checkedAt = typeof raw.checkedAt === "string" ? raw.checkedAt : null;
    const fresh = !!checkedAt && Date.now() - Date.parse(checkedAt) < 10 * 60 * 1000;
    const state = ["idle", "updating", "done", "failed"].includes(raw.state) ? raw.state : "idle";
    // A pending request means the button was pressed; the host updater hasn't started yet
    const queued = state !== "updating" && fs.existsSync(path.join(DIR, "request"));
    return {
      installed: fresh || state === "updating" || queued,
      state: queued ? "queued" : state, message: String(raw.message ?? ""), current: String(raw.current ?? ""), currentSubject: String(raw.currentSubject ?? ""),
      behind: Number(raw.behind) || 0, changes: Array.isArray(raw.changes) ? raw.changes.map(String).slice(0, 15) : [], checkedAt,
    };
  } catch { return EMPTY; }
}

/** Ask the host updater to pull and rebuild. The app itself never touches Docker. */
export function requestUpdate(): void {
  fs.writeFileSync(path.join(DIR, "request"), new Date().toISOString());
}
