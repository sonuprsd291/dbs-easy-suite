import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { pushToUsers } from "@/lib/notifications";

/** Sends a test notification to the signed-in person's devices and reports what each push service said. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const results = await pushToUsers([auth.user.id], { title: "Notifications are working", body: "You'll get alerts like this for new leads, messages and due tasks.", url: "/crm/today", kind: "test" });
  return NextResponse.json({ devices: results.length, sent: results.filter((r) => r.ok).length, results });
}
