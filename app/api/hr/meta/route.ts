import { NextRequest, NextResponse, connection } from "next/server";
import db, { toPublicUser } from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { hrSettings, netKey, officeNetwork, staff } from "@/lib/hr-db";
import { clientIp } from "@/lib/auth";
import { requireHr } from "@/lib/hr-api";
import { accountsOn, payFromAccounts } from "@/lib/hr-accounts";
import { PT_STATES } from "@/lib/hr-pay";

/** Who I am in HR, the settings the screens need, and (for managers) the staff list and team members to link. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireHr(req);
  if ("error" in auth) return auth.error;
  const me = staff.byUser(auth.user.id);
  const manager = auth.role === "manager";
  return NextResponse.json({
    role: auth.role, me: me ? { id: me.id, name: me.name } : null, settings: hrSettings(),
    ptStates: Object.entries(PT_STATES).map(([id, s]) => ({ id, name: s.name })),
    staff: manager ? staff.list(true).map((e) => ({ id: e.id, name: e.name, code: e.code, designation: e.designation, status: e.status, userId: e.userId })) : [],
    users: manager ? db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "hr")).map((u) => ({ id: u.id, name: u.name })) : [],
    // The internet address this device is on, to add the office Wi-Fi from the office
    here: manager ? { ip: netKey(clientIp(req)) ? clientIp(req) : null, office: officeNetwork(clientIp(req))?.name ?? null } : null,
    accounts: manager && accountsOn(), payFrom: manager ? await payFromAccounts() : [],
  }, { headers: { "Cache-Control": "private, no-store" } });
}
