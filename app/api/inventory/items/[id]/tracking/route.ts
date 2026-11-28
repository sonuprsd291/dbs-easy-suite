import { NextRequest, NextResponse, connection } from "next/server";
import { items, tracking } from "@/lib/inventory-db";
import { bad, requireInventory } from "@/lib/inventory-api";

type Ctx = { params: Promise<{ id: string }> };

/** Serial numbers in stock and batches (with expiry and stock per location) of one item */
export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const it = items.get((await params).id);
  if (!it) return bad("Item not found", 404);
  return NextResponse.json({
    tracking: it.tracking,
    serials: it.tracking === "serial" ? tracking.serials(it.id) : [],
    batches: it.tracking === "batch" ? tracking.batches(it.id, req.nextUrl.searchParams.get("empty") === "1") : [],
  });
}
