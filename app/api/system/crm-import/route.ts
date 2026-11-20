import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createBackup } from "@/lib/backup";
import { inspect, runImport, stash } from "@/lib/crm-import";

const MAX = 500 * 1024 * 1024;

/**
 * multipart (backup) → what the CRM backup holds and what importing it would change (nothing saved yet).
 * JSON { file, action: "import" } → backs this install up, then imports.
 */
export async function POST(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      const f = form?.get("backup");
      if (!f || typeof f !== "object" || !("arrayBuffer" in f)) return NextResponse.json({ error: "Choose the CRM backup file" }, { status: 400 });
      if (f.size > MAX) return NextResponse.json({ error: "That file is larger than 500 MB" }, { status: 400 });
      const name = stash(Buffer.from(await f.arrayBuffer()));
      return NextResponse.json(inspect(name));
    }
    const b = await req.json().catch(() => ({}));
    if (b.action !== "import" || typeof b.file !== "string") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    const before = await createBackup();
    const r = runImport(b.file);
    audit(auth.user.id, "crm.import", r.tables.map((t) => `${t.table}+${t.added}`).join(" ").slice(0, 300));
    return NextResponse.json({ ...r, backup: before.name });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The import failed. Nothing was changed." }, { status: 400 });
  }
}
