import { NextRequest, NextResponse, connection } from "next/server";
import { clientIp } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { punch, staff } from "@/lib/hr-db";
import { selfView, shapeAtt } from "@/lib/hr-views";
import { bad, requireHr } from "@/lib/hr-api";

/** My own HR (anyone with HR who's linked to a staff record). */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const e = staff.byUser(auth.user.id);
  if (!e) return NextResponse.json({ linked: false }, { headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json({ linked: true, ...selfView(e) }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Punch in or out: { lat, lng, accuracy, photo } */
export async function POST(req: NextRequest) {
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const e = staff.byUser(auth.user.id);
  if (!e) return bad("You aren't set up in HR yet. Ask HR to add you.");
  const r = punch(e, await req.json().catch(() => ({})), clientIp(req));
  if ("error" in r) return bad(r.error);
  audit(auth.user.id, `hr.punch.${r.did}`, e.name);
  return NextResponse.json({ did: r.did, today: shapeAtt(r.att) });
}
