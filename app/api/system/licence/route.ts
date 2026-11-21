import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { LICENCE_KEY, isIssuer, licenceState, readLicence, seatLimit } from "@/lib/licence";

/** This install's licence: status, plan, seats; and (on the issuer's install) the licences issued so far. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const issued = isIssuer() ? JSON.parse(db.settings.get("licence.issued") || "[]") : undefined;
  return NextResponse.json({ ...licenceState(), seats: seatLimit(), issuer: isIssuer(), issued });
}

/** { key } → check and save a licence key. */
export async function POST(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const key = typeof body.key === "string" ? body.key.trim().replace(/\s+/g, "") : "";
  const r = readLicence(key);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  const prev = db.settings.get(LICENCE_KEY);
  db.settings.set(LICENCE_KEY, key);
  const st = licenceState();
  if (st.status === "invalid") { // e.g. issued for another web address: keep the old one
    if (prev) db.settings.set(LICENCE_KEY, prev); else db.settings.set(LICENCE_KEY, "");
    return NextResponse.json({ error: st.message }, { status: 400 });
  }
  // Switch on the apps the new licence adds (an admin can still turn them off)
  const on = new Set<string>(JSON.parse(db.settings.get("modules.enabled") || "null") ?? st.allowed);
  for (const a of r.licence.apps) on.add(a);
  db.settings.set("modules.enabled", JSON.stringify([...on]));
  audit(auth.user.id, "licence.set", `${r.licence.client}: ${r.licence.apps.join(", ")}${r.licence.expires ? ` until ${r.licence.expires}` : ""}`);
  return NextResponse.json({ ...licenceState(), seats: seatLimit(), issuer: false });
}
