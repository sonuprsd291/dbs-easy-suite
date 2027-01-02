import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin, requireOwner } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { LICENCE_KEY, isIssuer, licenceState, readLicence, refreshLicenceStatus, seatLimit } from "@/lib/licence";
import { isPack, parentModule, parseEnabled } from "@/lib/modules";

/** This install's licence: status, plan, seats; and (on the issuer's install, for its Owner only) the licences issued so far. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const canIssue = isIssuer() && !!auth.raw.isOwner;
  const issued = canIssue ? JSON.parse(db.settings.get("licence.issued") || "[]") : undefined;
  return NextResponse.json({ ...licenceState(), seats: seatLimit(), issuer: isIssuer(), canIssue, issued });
}

/** { key } → check and save a licence key. */
export async function POST(req: NextRequest) {
  await connection();
  const auth = isIssuer() ? requireOwner(req) : requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const key = typeof body.key === "string" ? body.key.trim().replace(/\s+/g, "") : "";
  const r = readLicence(key);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  await refreshLicenceStatus(key);
  const st = licenceState(Date.now(), key);
  if (st.status === "unverified") return NextResponse.json({ error: st.message }, { status: 503 });
  if (st.status === "invalid" || st.status === "expired" || st.status === "revoked") {
    return NextResponse.json({ error: st.message }, { status: 400 });
  }

  // Save the key and the apps together so the old licence survives a failed activation.
  // A new install starts with the licence's main app only (the first one in it); the package's other apps are
  // offered with Install. An install that already has apps keeps them, and newly added ones wait for Install too.
  const saved = db.settings.get("modules.enabled");
  const fresh = !saved && !db.settings.get(LICENCE_KEY);
  const current = fresh ? [] : parseEnabled(saved);
  const on = new Set(current.filter((a) => a !== "core" && st.allowed.includes(a)));
  if (![...on].some((a) => !isPack(a))) {
    const main = r.licence.apps.find((a) => st.allowed.includes(a) && !isPack(a)) ?? r.licence.apps.map(parentModule).find((a) => st.allowed.includes(a as never));
    if (main) on.add(main as never);
  }
  db.settings.setMany({ [LICENCE_KEY]: key, "modules.enabled": JSON.stringify([...on]) });
  audit(auth.user.id, "licence.set", `${r.licence.client}: ${r.licence.apps.join(", ")}${r.licence.expires ? ` until ${r.licence.expires}` : ""}`);
  return NextResponse.json({ ...licenceState(), seats: seatLimit(), issuer: false });
}
