import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

/** { ids, action: "delete" } (admins only). Their leads stay; they just lose the link to the contact. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown; action?: unknown };
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((x): x is string => typeof x === "string"))].slice(0, 1000) : [];
  if (!ids.length) return NextResponse.json({ error: "Pick some contacts first" }, { status: 400 });
  if (body.action !== "delete") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  if (auth.user.role !== "admin") return NextResponse.json({ error: "Only admins can delete contacts" }, { status: 403 });
  let n = 0;
  for (const id of ids) if (db.contact.findById(id)) { db.contact.delete(id); n++; }
  audit(auth.user.id, "contact.bulk_delete", `${n} contacts`);
  return NextResponse.json({ deleted: n });
}
