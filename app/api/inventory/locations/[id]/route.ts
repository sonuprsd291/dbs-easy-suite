import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { locations } from "@/lib/inventory-db";
import { bad, cleanLocation, requireInventory } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const prev = locations.get((await params).id);
  if (!prev?.active) return bad("Location not found", 404);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.isDefault === true) { locations.setDefault(prev.id); audit(auth.user.id, "inventory.location.default", prev.name); return NextResponse.json(locations.get(prev.id)); }
  const v = cleanLocation({ name: prev.name, address: prev.address, branchId: prev.branchId, ...b });
  if ("error" in v) return bad(v.error);
  if (locations.list().some((l) => l.id !== prev.id && l.name.toLowerCase() === v.value.name.toLowerCase())) return bad(`There's already a location called ${v.value.name}`);
  const l = locations.update(prev.id, v.value);
  audit(auth.user.id, "inventory.location.update", v.value.name);
  return NextResponse.json(l);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const prev = locations.get((await params).id);
  if (!prev?.active) return bad("Location not found", 404);
  const err = locations.archive(prev.id);
  if (err) return bad(err);
  audit(auth.user.id, "inventory.location.close", prev.name);
  return NextResponse.json({ ok: true });
}
