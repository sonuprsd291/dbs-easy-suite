import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { featureOn } from "@/lib/features";
import { DETAIL_KEYS, branchForPin, branchSettings, cleanPins, listBranches, routeUnbranched, saveBranch, saveBranchSettings } from "@/lib/branches";

/** Branches. Everyone in the CRM gets names (to show and pick); admins also get PINs, team and settings. ?pin= tests routing. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const pin = req.nextUrl.searchParams.get("pin");
  if (pin !== null) { const f = req.nextUrl.searchParams.get("field"), v = req.nextUrl.searchParams.get("value"); const b = branchForPin(pin, f && v ? { [f]: v } : null); return NextResponse.json({ branch: b ? { id: b.id, name: b.name } : null }); }
  const admin = auth.user.role === "admin";
  const count = new Map((db.query<{ branchId: string; n: number }>("SELECT branchId, COUNT(*) AS n FROM Lead WHERE branchId IS NOT NULL GROUP BY branchId")).map((r) => [r.branchId, r.n]));
  return NextResponse.json({
    branches: listBranches().map((b) => admin ? { ...b, leads: count.get(b.id) ?? 0 } : { id: b.id, name: b.name, supportName: b.supportName, supportPhone: b.supportPhone, reviewUrl: b.details.reviewUrl ?? null }),
    settings: admin ? branchSettings() : undefined,
  });
}

/** Create or update one branch ({ id?, name, pins, members, supportName, supportPhone }), or save settings ({ settings }). */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  // Branches come with the Repair Service pack: with it off or unlicensed, nothing is saved
  if (!featureOn("branches")) return NextResponse.json({ error: "Branches need the Repair Service pack" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.settings && typeof b.settings === "object") { saveBranchSettings(b.settings as never); return NextResponse.json({ settings: branchSettings() }); }
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
  if (!name) return NextResponse.json({ error: "Give the branch a name" }, { status: 400 });
  const pins = cleanPins(b.pins);
  // A PIN prefix can belong to one branch only
  const onlyField = typeof b.onlyField === "string" ? b.onlyField.trim().slice(0, 60) : "";
  const onlyValue = onlyField && typeof b.onlyValue === "string" ? b.onlyValue.trim().slice(0, 80) : "";
  // The same PIN rule can be in two branches only when one of them is for some leads only (e.g. printers)
  const cond = (x: { onlyField: string | null; onlyValue: string | null }) => `${x.onlyField ?? ""}=${(x.onlyValue ?? "").toLowerCase()}`;
  const mine = cond({ onlyField: onlyField || null, onlyValue: onlyValue || null });
  const clash = listBranches().filter((x) => x.id !== b.id && cond(x) === mine).flatMap((x) => x.pins.filter((p) => pins.includes(p)).map((p) => `${p} (${x.name})`));
  if (clash.length) return NextResponse.json({ error: `Already used by another branch: ${clash.slice(0, 5).join(", ")}` }, { status: 400 });
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  // Receipt / invoice details; images come as small data: URLs
  const details: Record<string, string> = {};
  const raw = (b.details && typeof b.details === "object" ? b.details : {}) as Record<string, unknown>;
  for (const k of DETAIL_KEYS) {
    const v = raw[k];
    if (typeof v !== "string" || !v.trim()) continue;
    if (k === "upiQr" || k === "stamp") { if (/^data:image\/(png|jpeg);base64,/.test(v) && v.length < 600_000) details[k] = v; continue; }
    if (k === "reviewUrl" && !/^https:\/\//.test(v.trim())) continue;
    details[k] = v.trim().slice(0, k === "terms" ? 4000 : k === "address" || k === "footer" ? 400 : 120);
  }
  const saved = saveBranch({ id: typeof b.id === "string" ? b.id : undefined, name, pins, members: Array.isArray(b.members) ? b.members.map(String) : [], supportName: str(b.supportName, 60), supportPhone: str(b.supportPhone, 20), onlyField: onlyField || null, onlyValue: onlyValue || null, details });
  audit(auth.user.id, "branch.save", saved.name);
  // Leads that had no branch and match the new PIN codes go there now
  const moved = routeUnbranched(auth.user.id);
  return NextResponse.json({ ...saved, moved });
}
