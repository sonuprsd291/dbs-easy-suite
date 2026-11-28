import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { branchForPin, branchSettings, cleanPins, listBranches, saveBranch, saveBranchSettings } from "@/lib/branches";

/** Branches. Everyone in the CRM gets names (to show and pick); admins also get PINs, team and settings. ?pin= tests routing. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const pin = req.nextUrl.searchParams.get("pin");
  if (pin !== null) { const b = branchForPin(pin); return NextResponse.json({ branch: b ? { id: b.id, name: b.name } : null }); }
  const admin = auth.user.role === "admin";
  const count = new Map((db.query<{ branchId: string; n: number }>("SELECT branchId, COUNT(*) AS n FROM Lead WHERE branchId IS NOT NULL GROUP BY branchId")).map((r) => [r.branchId, r.n]));
  return NextResponse.json({
    branches: listBranches().map((b) => admin ? { ...b, leads: count.get(b.id) ?? 0 } : { id: b.id, name: b.name, supportName: b.supportName, supportPhone: b.supportPhone }),
    settings: admin ? branchSettings() : undefined,
  });
}

/** Create or update one branch ({ id?, name, pins, members, supportName, supportPhone }), or save settings ({ settings }). */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.settings && typeof b.settings === "object") { saveBranchSettings(b.settings as never); return NextResponse.json({ settings: branchSettings() }); }
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
  if (!name) return NextResponse.json({ error: "Give the branch a name" }, { status: 400 });
  const pins = cleanPins(b.pins);
  // A PIN prefix can belong to one branch only
  const clash = listBranches().filter((x) => x.id !== b.id).flatMap((x) => x.pins.filter((p) => pins.includes(p)).map((p) => `${p} (${x.name})`));
  if (clash.length) return NextResponse.json({ error: `Already used by another branch: ${clash.slice(0, 5).join(", ")}` }, { status: 400 });
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const saved = saveBranch({ id: typeof b.id === "string" ? b.id : undefined, name, pins, members: Array.isArray(b.members) ? b.members.map(String) : [], supportName: str(b.supportName, 60), supportPhone: str(b.supportPhone, 20) });
  audit(auth.user.id, "branch.save", saved.name);
  return NextResponse.json(saved);
}
