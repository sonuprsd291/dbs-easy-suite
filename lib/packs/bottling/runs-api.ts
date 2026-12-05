/** Production entry checks shared by the routes */
import { loosePrevFor, orders, plantSettings, products, r3, runMaths } from "./db";
import { int, isDate } from "./access";
import { up } from "./terms";
import { productIdFrom } from "./simple";

/** Whole numbers only (text in a number field is refused), whole packs, 0 ≤ loose < units per pack. Extra-material wastage may be decimal (litres, kg). */
export function cleanRun(b: Record<string, unknown>, locationId: string, exceptId?: string, fixedLoosePrev?: number) {
  const made = b.orderId ? null : productIdFrom(b);
  if (made && typeof made === "object") return { error: made.error };
  if (made) b = { ...b, productId: made };
  const t = plantSettings().terms;
  const LABEL: Record<string, string> = { filled: `${up(t.units)} ${t.filled}`, rejected: `Rejected ${t.units}`, test: `${up(t.units)} for testing`, boxes: `${up(t.packs)} packed`,
    sleeveWaste: `${t.sleeve} wastage`, capWaste: `${t.cap} wastage`, boxWaste: `${t.box} wastage` };
  const order = b.orderId ? orders.get(String(b.orderId)) : null;
  if (b.orderId && !order) return { error: "Order not found" };
  const p = products.get(order?.productId ?? String(b.productId ?? ""));
  if (!p) return { error: "Choose the order, or the product for stock production" };
  const f: Record<string, number> = {};
  for (const k of ["filled", "rejected", "test", "boxes", "sleeveWaste", "capWaste", "boxWaste"]) {
    const raw = b[k] === "" || b[k] === undefined || b[k] === null ? (k === "boxes" ? undefined : 0) : b[k];
    if (raw === undefined) continue;
    const n = int(raw);
    if (Number.isNaN(n)) return { error: `${LABEL[k]} must be a whole number (0 or more)` };
    f[k] = n;
  }
  if (!f.filled) return { error: `Enter the ${t.units} ${t.filled}` };
  const xw: Record<string, number> = {};
  let given: Record<string, unknown> = {};
  if (typeof b.extraWaste === "string") { try { given = JSON.parse(b.extraWaste) as Record<string, unknown>; } catch { given = {}; } }
  else if (b.extraWaste && typeof b.extraWaste === "object") given = b.extraWaste as Record<string, unknown>;
  for (const x of p.extras) {
    const v = given[x.itemId];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return { error: "Wastage must be a number (0 or more)" };
    if (n > 0) xw[x.itemId] = r3(n);
  }
  const loosePrev = fixedLoosePrev ?? loosePrevFor(p.id, locationId, exceptId);
  const base = { filled: f.filled, loosePrev, rejected: f.rejected, test: f.test, boxes: 0, sleeveWaste: f.sleeveWaste, capWaste: f.capWaste, boxWaste: f.boxWaste };
  const m0 = runMaths(base, p.perBox);
  if (m0.good < 0) return { error: `Rejected and testing ${t.units} can't be more than the ${t.units} available` };
  const boxes = f.boxes ?? m0.maxBoxes;
  if (boxes > m0.maxBoxes) return { error: `${m0.good} good ${t.units} make at most ${m0.maxBoxes} ${t.packs} of ${p.perBox}` };
  const m = runMaths({ ...base, boxes }, p.perBox);
  const date = isDate(b.date) ? (b.date as string) : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  return { v: { ...base, boxes, looseLeft: m.looseLeft, extraWaste: Object.keys(xw).length ? JSON.stringify(xw) : null, date, shift: typeof b.shift === "string" ? b.shift.slice(0, 20) || null : null, orderId: order?.id ?? null, productId: p.id,
    notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 500) || null : null }, maths: m, product: p };
}
