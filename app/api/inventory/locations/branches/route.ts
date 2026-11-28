import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { featureOn } from "@/lib/features";
import { listBranches } from "@/lib/branches";
import { locations } from "@/lib/inventory-db";
import { bad, requireInventory } from "@/lib/inventory-api";

/** One stock location for each branch that doesn't have one yet (Branches feature only). */
export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "manage");
  if ("error" in auth) return auth.error;
  if (!featureOn("branches")) return bad("Branches are switched off");
  const have = locations.list();
  const made: string[] = [];
  for (const b of listBranches()) {
    if (have.some((l) => l.branchId === b.id)) continue;
    const name = have.some((l) => l.name.toLowerCase() === b.name.toLowerCase()) ? `${b.name} store` : b.name;
    locations.create({ name, address: null, branchId: b.id });
    made.push(name);
  }
  if (made.length) audit(auth.user.id, "inventory.location.create", made.join(", "));
  return NextResponse.json({ ok: true, created: made });
}
