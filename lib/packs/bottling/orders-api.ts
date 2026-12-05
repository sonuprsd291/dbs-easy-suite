/** Sales order helpers shared by the routes */
import db, { toPublicUser } from "@/lib/db";
import { notify } from "@/lib/notifications";
import { userHasApp } from "@/lib/apps";
import { vendors } from "@/lib/accounts-db";
import { items } from "@/lib/inventory-db";
import { purchases } from "@/lib/inventory-purchase";
import { int, isDate, plantRole } from "./access";
import { productIdFrom } from "./simple";
import { istToday, materialCheck, orders, plantSettings, products, type Order } from "./db";

/** Shortfall → draft purchase orders, one per supplier (the material's usual supplier); returns what couldn't be placed */
export function raisePurchase(o: Order, userId: string) {
  const { short } = materialCheck(o);
  const bySupplier = new Map<string, typeof short>();
  const noSupplier: string[] = [];
  const clientSends: string[] = [];
  for (const s of short) {
    if (s.client) { clientSends.push(`${s.name} ${Math.ceil(s.short)}`); continue; }
    const open = purchases.list({ itemId: s.itemId, status: "open" }).reduce((n, po) => n + po.lines.filter((l) => l.itemId === s.itemId).reduce((x, l) => x + Math.max(0, l.qty - l.received), 0), 0);
    const need = Math.max(0, s.short - open);
    if (!need) continue;
    if (!s.supplierId || !vendors.get(s.supplierId)) { noSupplier.push(s.name); continue; }
    bySupplier.set(s.supplierId, [...(bySupplier.get(s.supplierId) ?? []), { ...s, short: need }]);
  }
  const made: string[] = [];
  for (const [vid, ls] of bySupplier) {
    const v = vendors.get(vid)!;
    const po = purchases.create({ vendorId: vid, date: istToday(), expectedDate: o.materialBy && o.materialBy >= istToday() ? o.materialBy : null, locationId: o.locationId, notes: `For ${o.ref} · ${o.party}`,
      lines: ls.map((l) => ({ itemId: l.itemId, qty: Math.ceil(l.short), rate: items.get(l.itemId)?.costRate ?? 0, gstRate: items.get(l.itemId)?.gstRate ?? 18 })) }, v, "draft", userId);
    made.push(po.ref);
  }
  if (made.length || noSupplier.length || clientSends.length) {
    const to = db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "inventory") && ["owner", "procurement", "head"].includes(plantRole(u))).map((u) => u.id);
    void notify(to, { kind: "stock", title: `Material short for ${o.ref} (${o.party})`, body: [made.length ? `Draft ${made.join(", ")} made` : "", noSupplier.length ? `No usual supplier: ${noSupplier.join(", ")}` : "", clientSends.length ? `Ask ${o.party} to send: ${clientSends.join(", ")}` : ""].filter(Boolean).join(" · "), url: "/inventory/purchases?status=open" });
  }
  return { made, noSupplier, clientSends };
}

export function confirmOrder(id: string, userId: string) {
  const o = orders.get(id)!;
  orders.setStatus(id, "confirmed");
  orders.refresh(id);
  const after = orders.get(id)!;
  return { order: after, purchase: after.status === "confirmed" ? raisePurchase(after, userId) : { made: [], noSupplier: [] } };
}

export function cleanOrder(b: Record<string, unknown>) {
  const made = productIdFrom(b);
  if (made && typeof made === "object") return { error: made.error };
  if (made) b = { ...b, productId: made };
  const p = products.get(String(b.productId ?? ""));
  if (!p) return { error: "Choose the product (brand, size and pack)" };
  const bottles = int(b.bottles);
  if (!bottles) return { error: `Enter the quantity in ${plantSettings().terms.units} (a whole number)` };
  const party = typeof b.party === "string" ? b.party.trim().slice(0, 160) : "";
  if (!party) return { error: "Enter the party" };
  const d = (k: string) => (isDate(b[k]) ? (b[k] as string) : null);
  return { v: { date: d("date") ?? new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), locationId: String(b.locationId ?? ""), party, contactId: null, productId: p.id, bottles,
    rate: Math.max(0, Math.round(Number(b.rate) || 0)), deliverTo: typeof b.deliverTo === "string" ? b.deliverTo.trim().slice(0, 200) || null : null, materialBy: d("materialBy"), requiredDate: d("requiredDate"),
    notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 1000) || null : null }, warning: bottles % p.perBox ? `${bottles} isn't a whole number of ${plantSettings().terms.packs} (${p.perBox} per ${plantSettings().terms.pack}): ${Math.floor(bottles / p.perBox)} ${plantSettings().terms.packs} + ${bottles % p.perBox} loose` : null };
}

