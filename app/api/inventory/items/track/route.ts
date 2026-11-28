import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { items } from "@/lib/inventory-db";
import { requireInventory } from "@/lib/inventory-api";

/** Start tracking stock for items made in Billing: { ids } or { all: true } */
export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as { ids?: unknown; all?: unknown };
  let n = 0;
  if (b.all === true) n = items.trackAll();
  else if (Array.isArray(b.ids)) { const ids = b.ids.filter((x): x is string => typeof x === "string").slice(0, 5000); items.track(ids); n = ids.length; }
  if (n) audit(auth.user.id, "inventory.item.track", `${n} item${n === 1 ? "" : "s"}`);
  return NextResponse.json({ ok: true, count: n });
}
