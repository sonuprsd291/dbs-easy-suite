import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isIssuer, issueLicence, readLicence } from "@/lib/licence";
import { MODULES, type ModuleId } from "@/lib/modules";

/** Issuer's install only: { client, apps, expires?, domain?, users? } → a signed licence key. */
export async function POST(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  if (!isIssuer()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const client = typeof b.client === "string" ? b.client.trim() : "";
  if (!client) return NextResponse.json({ error: "Enter the client's name" }, { status: 400 });
  const ids = MODULES.filter((m) => !m.core && m.available).map((m) => m.id);
  const apps = (Array.isArray(b.apps) ? b.apps : []).filter((a: unknown): a is ModuleId => ids.includes(a as ModuleId));
  if (!apps.length) return NextResponse.json({ error: "Pick at least one app" }, { status: 400 });
  const expires = typeof b.expires === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.expires) ? b.expires : undefined;
  const domain = typeof b.domain === "string" ? b.domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") : "";
  if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return NextResponse.json({ error: "Web address should look like crm.client.com" }, { status: 400 });
  const users = Number(b.users) > 0 ? Math.floor(Number(b.users)) : undefined;
  const key = issueLicence({ client, apps, expires, domain: domain || undefined, users });
  const l = (readLicence(key) as { ok: true; licence: object }).licence;
  const issued = JSON.parse(db.settings.get("licence.issued") || "[]") as unknown[];
  db.settings.set("licence.issued", JSON.stringify([{ ...l, key }, ...issued].slice(0, 500)));
  audit(auth.user.id, "licence.issue", `${client}: ${apps.join(", ")}${expires ? ` until ${expires}` : ""}`);
  return NextResponse.json({ key, licence: l });
}
