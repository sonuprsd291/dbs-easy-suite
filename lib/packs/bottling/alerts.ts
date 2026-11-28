/** Private Label Plant pack: alerts (bell and phone) and the owner's daily summary. Runs every few minutes; each alert once. */
import db, { toPublicUser } from "@/lib/db";
import { notify } from "@/lib/notifications";
import { userHasApp } from "@/lib/apps";
import { plantRole, type PlantRole } from "./access";
import { istToday, orders, plantSettings, runs } from "./db";
import { plural } from "./terms";
import { dashboard, trackerRow, wastage } from "./reports";

function who(roles: PlantRole[]): string[] {
  return db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "inventory") && roles.includes(plantRole(u))).map((u) => u.id);
}
const once = (key: string) => { const k = `bottling.alerted.${key}`; if (db.settings.get(k)) return false; db.settings.set(k, new Date().toISOString()); return true; };
const istHour = () => new Date(Date.now() + 330 * 60000).getUTCHours();

/** A production entry's wastage over the limit, or well above the brand's usual: tell the Plant Head and Owner */
export function checkWastage(runId: string, limit: number) {
  const r = runs.get(runId);
  if (!r) return;
  const one = wastage([r]);
  const hist = wastage(runs.list({ status: "approved", productId: r.productId }).filter((x) => x.id !== r.id));
  const T = plantSettings().terms;
  const hits = ([[T.sleeve, one.sleevePct, hist.sleevePct], [T.cap, one.capPct, hist.capPct], [T.box, one.boxPct, hist.boxPct]] as const)
    .filter(([, p, avg]) => p > limit || (avg > 0 && p > avg * 1.5 && p > 0.5));
  if (!hits.length) return;
  void notify(who(["owner", "head"]), { kind: "stock", title: `High wastage on run #${r.number}`, body: hits.map(([n, p, avg]) => `${n} ${p}%${avg ? ` (usual ${avg}%)` : ""}`).join(" · "), url: `/inventory/plant/production?run=${r.id}` });
}

export async function runPlantAlerts() {
  const today = istToday();
  // Entries waiting for approval more than 12 hours
  const old = runs.list({ status: "pending" }).filter((r) => Date.now() - Date.parse(r.createdAt) > 12 * 3600e3);
  if (old.length && once(`pending.${today}.${istHour()}`)) await notify(who(["head"]).length ? who(["head"]) : who(["owner"]), { kind: "stock", title: `${old.length} production entr${old.length === 1 ? "y" : "ies"} waiting for approval`, body: old.slice(0, 4).map((r) => `#${r.number} · ${r.date}`).join(" · "), url: "/inventory/plant/production?status=pending" });
  // Stock badges that got worse
  const d = dashboard([], null, today, today);
  const prev = (() => { try { return JSON.parse(db.settings.get("bottling.badges") || "{}") as Record<string, string>; } catch { return {}; } })();
  const next: Record<string, string> = {};
  const worse: string[] = [];
  for (const rows of Object.values(d.blocks)) for (const x of rows) {
    const k = `${x.plantId}|${x.itemId}`; next[k] = x.badge;
    if (x.badge !== "ok" && x.badge !== prev[k]) worse.push(`${x.name} (${x.plant}): ${{ negative: "negative", out: "out of stock", deficit: "deficit", low: "low" }[x.badge]}`);
  }
  db.settings.set("bottling.badges", JSON.stringify(next));
  if (worse.length) await notify(who(["owner", "head", "procurement"]), { kind: "stock", title: worse.length === 1 ? `Stock: ${worse[0]}` : `${worse.length} materials need attention`, body: worse.slice(0, 5).join(" · "), url: "/inventory/plant" });
  // 9 am: orders due within 3 days and not packed
  if (istHour() >= 9 && once(`due.${today}`)) {
    const soon = new Date(Date.parse(today) + 3 * 864e5).toISOString().slice(0, 10);
    const due = orders.list({ status: "open" }).filter((o) => o.status !== "draft" && o.requiredDate && o.requiredDate <= soon).map(trackerRow).filter((t) => t.packed < t.orderedBoxes);
    if (due.length) await notify(who(["owner", "head", "sales"]), { kind: "stock", title: `${due.length} order${due.length === 1 ? "" : "s"} due in 3 days, not packed`, body: due.slice(0, 4).map((t) => `${t.ref} ${t.party} (${t.packed}/${t.orderedBoxes} boxes)`).join(" · "), url: "/inventory/plant/orders" });
  }
  // 8 pm: the day's summary for the owner
  if (istHour() >= 20 && once(`summary.${today}`)) {
    const k = d.kpi, T = plantSettings().terms;
    const alerts = Object.values(d.blocks).flat().filter((x) => x.badge !== "ok").length;
    await notify(who(["owner"]), { kind: "stock", title: `Today: ${k.filled.toLocaleString("en-IN")} ${T.units} ${T.filled}, ${k.boxes} ${T.packs} packed`,
      body: `Wastage: ${plural(T.sleeve).toLowerCase()} ${k.sleevePct}%, ${plural(T.cap).toLowerCase()} ${k.capPct}%, ${plural(T.box).toLowerCase()} ${k.boxPct}% · dispatched ${k.dispatched} ${T.packs} · ${alerts} stock alert${alerts === 1 ? "" : "s"} · ${k.openOrders} open orders`, url: "/inventory/plant" });
  }
}
