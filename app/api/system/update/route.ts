import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createBackup } from "@/lib/backup";
import { readUpdateStatus, requestUpdate } from "@/lib/updater";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(readUpdateStatus());
}

/** Back up, then ask the host updater to update this install. */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const st = readUpdateStatus();
  if (!st.installed) return NextResponse.json({ error: "The server updater isn't installed yet" }, { status: 409 });
  if (st.state === "updating" || st.state === "queued") return NextResponse.json({ error: "An update is already running" }, { status: 409 });
  try {
    await createBackup();
    requestUpdate();
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not start the update" }, { status: 500 });
  }
  audit(auth.user.id, "system.update", `from ${st.current}`);
  return NextResponse.json({ ok: true });
}
