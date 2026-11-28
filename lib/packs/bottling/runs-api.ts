/** Production entry checks shared by the routes */
import { loosePrevFor, orders, products, runMaths } from "./db";
import { int, isDate } from "./access";

/** Whole numbers only (text in a number field is refused), whole boxes, 0 ≤ loose < bottles per box */
export function cleanRun(b: Record<string, unknown>, locationId: string, exceptId?: string) {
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
  if (!f.filled) return { error: "Enter the bottles filled" };
  const loosePrev = loosePrevFor(p.id, locationId, exceptId);
  const base = { filled: f.filled, loosePrev, rejected: f.rejected, test: f.test, boxes: 0, sleeveWaste: f.sleeveWaste, capWaste: f.capWaste, boxWaste: f.boxWaste };
  const m0 = runMaths(base, p.perBox);
  if (m0.good < 0) return { error: "Rejected and testing bottles can't be more than the bottles available" };
  const boxes = f.boxes ?? m0.maxBoxes;
  if (boxes > m0.maxBoxes) return { error: `${m0.good} good bottles make at most ${m0.maxBoxes} boxes of ${p.perBox}` };
  const m = runMaths({ ...base, boxes }, p.perBox);
  const date = isDate(b.date) ? (b.date as string) : new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  return { v: { ...base, boxes, looseLeft: m.looseLeft, date, shift: typeof b.shift === "string" ? b.shift.slice(0, 20) || null : null, orderId: order?.id ?? null, productId: p.id,
    notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 500) || null : null }, maths: m, product: p };
}
const LABEL: Record<string, string> = { filled: "Bottles filled", rejected: "Rejected bottles", test: "Bottles for testing", boxes: "Boxes packed", sleeveWaste: "Sleeve wastage", capWaste: "Cap wastage", boxWaste: "Box wastage" };
