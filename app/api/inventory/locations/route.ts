import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { locations } from "@/lib/inventory-db";
import { bad, cleanLocation, requireInventory } from "@/lib/inventory-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  return NextResponse.json({ locations: locations.list() });
}

export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  const v = cleanLocation((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if ("error" in v) return bad(v.error);
  if (locations.list().some((l) => l.name.toLowerCase() === v.value.name.toLowerCase())) return bad(`There's already a location called ${v.value.name}`);
  const l = locations.create(v.value);
  audit(auth.user.id, "inventory.location.create", l.name);
  return NextResponse.json(l, { status: 201 });
}
