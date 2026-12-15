import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isIssuer, licenceState, seatLimit } from "@/lib/licence";
import { activateLicence } from "@/lib/licence-activate";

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
  const r = await activateLicence(key, { waitForCheck: true });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  audit(auth.user.id, "licence.set", `${r.client}: ${r.apps.join(", ")}${r.state.licence?.expires ? ` until ${r.state.licence.expires}` : ""}`);
  return NextResponse.json({ ...licenceState(), seats: seatLimit(), issuer: false });
}
