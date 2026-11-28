/**
 * Private Label Plant pack: client portal. A client (party) gets a secret link that shows their own orders, what's packed,
 * their dispatches and the material of theirs we hold. Nothing else: no prices, no other clients, no internal notes.
 */
import crypto from "crypto";
import { getBrand } from "@/lib/config";
import { bd, dispatches, istToday, orders, plantSettings, products, sameParty } from "./db";
import { clientStatement } from "./reports";

export type PortalLink = { token: string; party: string; active: boolean; createdBy: string | null; createdAt: string; lastSeenAt: string | null };

let ready = false;
function pd() {
  const g = bd();
  if (!ready) { g.exec("CREATE TABLE IF NOT EXISTS BtlPortal (token TEXT PRIMARY KEY, party TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, createdBy TEXT, createdAt TEXT NOT NULL, lastSeenAt TEXT)"); ready = true; }
  return g;
}
const row = (r: Omit<PortalLink, "active"> & { active: number }): PortalLink => ({ ...r, active: !!r.active });

export const portal = {
  list(): PortalLink[] { return (pd().prepare("SELECT * FROM BtlPortal WHERE active = 1 ORDER BY party COLLATE NOCASE").all() as (Omit<PortalLink, "active"> & { active: number })[]).map(row); },
  forParty(party: string) { return portal.list().find((l) => sameParty(l.party, party)) ?? null; },
  /** One live link per client; asking again returns it */
  create(party: string, userId: string): PortalLink {
    const have = portal.forParty(party);
    if (have) return have;
    const token = crypto.randomBytes(24).toString("base64url");
    pd().prepare("INSERT INTO BtlPortal (token, party, createdBy, createdAt) VALUES (?,?,?,?)").run(token, party.trim(), userId, new Date().toISOString());
    return portal.forParty(party)!;
  },
  revoke(token: string) { pd().prepare("UPDATE BtlPortal SET active = 0 WHERE token = ?").run(token); },
  byToken(token: string): PortalLink | null {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const r = pd().prepare("SELECT * FROM BtlPortal WHERE token = ? AND active = 1").get(token) as (Omit<PortalLink, "active"> & { active: number }) | undefined;
    return r ? row(r) : null;
  },
  seen(token: string) { pd().prepare("UPDATE BtlPortal SET lastSeenAt = ? WHERE token = ?").run(new Date().toISOString(), token); },
};

const LABEL: Record<string, string> = { confirmed: "Confirmed", ready: "Confirmed", production: "In production", packed: "Packed, ready to ship", part_dispatched: "Partly dispatched", dispatched: "Dispatched", closed: "Delivered" };

/** What the client sees */
export function portalView(party: string) {
  const os = orders.list().filter((o) => sameParty(o.party, party) && !["draft", "cancelled"].includes(o.status));
  const ids = new Set(os.map((o) => o.id));
  return {
    business: getBrand().name, party, terms: plantSettings().terms,
    orders: os.map((o) => {
      const pr = orders.progress(o); const p = products.get(o.productId);
      return { ref: o.ref, date: o.date, product: p?.name ?? "", bottles: o.bottles, boxes: pr.orderedBoxes, perBox: pr.perBox, packed: Math.min(pr.packed, pr.orderedBoxes), dispatched: pr.dispatched,
        status: LABEL[o.status] ?? o.status, open: !["dispatched", "closed"].includes(o.status), requiredDate: o.requiredDate, deliverTo: o.deliverTo };
    }),
    dispatches: dispatches.list().filter((d) => d.status === "done" && d.orderId && ids.has(d.orderId)).map((d) => {
      const p = products.get(d.productId);
      return { challan: d.challan, date: d.date, order: orders.get(d.orderId!)?.ref ?? "", product: p?.name ?? "", boxes: d.boxes, bottles: d.boxes * (p?.perBox ?? 1), replacement: d.damaged, vehicle: d.vehicle, invoiceNo: d.invoiceNo, deliverTo: d.deliverTo };
    }),
    material: clientStatement([], null, "2000-01-01", istToday(), party).map((r) => ({ name: r.name, received: r.received + r.opening, used: r.used, wasted: r.wasted, adjusted: r.adjusted, held: r.closing })),
    asOf: new Date().toISOString(),
  };
}
