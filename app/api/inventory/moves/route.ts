import { NextRequest, NextResponse, connection } from "next/server";
import { audit } from "@/lib/audit";
import { KIND_LABEL, listMoves, recordMove, type MoveInput } from "@/lib/inventory-db";
import { alertLow, bad, isDate, requireInventory, seesCost, todayIso } from "@/lib/inventory-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireInventory(req, "read");
  if ("error" in auth) return auth.error;
  const sp = req.nextUrl.searchParams;
  const g = (k: string) => sp.get(k) || undefined;
  const moves = listMoves({ itemId: g("itemId"), locationId: g("locationId"), kind: g("kind"), from: isDate(g("from")) ? g("from") : undefined, to: isDate(g("to")) ? g("to") : undefined, groupId: g("group"), limit: Number(sp.get("limit")) || 1000 });
  return NextResponse.json({ moves: seesCost(auth.role) ? moves : moves.map((m) => ({ ...m, costRate: 0 })) });
}

const KINDS = ["in", "out", "adjust", "transfer"] as const;

/** Record stock in / out / a count adjustment / a transfer. Adjustments and costs: managers only. */
export async function POST(req: NextRequest) {
  const auth = requireInventory(req, "record");
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const kind = KINDS.find((k) => k === b.kind);
  if (!kind) return bad("Choose stock in, out, adjust or transfer");
  if (kind === "adjust" && auth.role !== "manager") return bad("Only an inventory manager can adjust stock counts", 403);
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 500).map((l: { itemId?: unknown; qty?: unknown; costRate?: unknown; serials?: unknown; batchId?: unknown; batchNo?: unknown; expiry?: unknown }) => ({
    itemId: String(l?.itemId ?? ""), qty: Number(l?.qty ?? 0),
    serials: Array.isArray(l?.serials) ? (l.serials as unknown[]).slice(0, 2000).map(String) : undefined,
    batchId: typeof l?.batchId === "string" && l.batchId ? l.batchId : null, batchNo: typeof l?.batchNo === "string" ? l.batchNo : null,
    expiry: typeof l?.expiry === "string" && isDate(l.expiry) ? l.expiry : null,
    ...(auth.role === "manager" && l?.costRate !== undefined && l?.costRate !== "" && l?.costRate !== null ? { costRate: Number(l.costRate) } : {}),
  }));
  if (lines.some((l) => "costRate" in l && (!Number.isFinite(l.costRate) || (l.costRate as number) < 0))) return bad("Cost must be 0 or more");
  const input: MoveInput = {
    kind, date: isDate(b.date) ? b.date : todayIso(), locationId: String(b.locationId ?? ""), toLocationId: typeof b.toLocationId === "string" ? b.toLocationId : null,
    note: typeof b.note === "string" ? b.note.trim().slice(0, 300) || null : null, lines,
  };
  if (input.date > todayIso()) return bad("The date can't be in the future");
  const r = recordMove(input, auth.user.id);
  if ("error" in r) return bad(r.error);
  audit(auth.user.id, "inventory.move", `${KIND_LABEL[kind]} #${r.number}, ${lines.length} item${lines.length === 1 ? "" : "s"}`);
  alertLow(r.low);
  return NextResponse.json({ ok: true, groupId: r.groupId, number: r.number, low: r.low.length }, { status: 201 });
}
