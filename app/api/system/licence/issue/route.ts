import { NextRequest, NextResponse, connection } from "next/server";
import db, { getDb } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isIssuer, issueLicence, readLicence, revokedLicenceSetting, type LicencePayload } from "@/lib/licence";
import { MODULES, type ModuleId } from "@/lib/modules";

type IssuedLicence = LicencePayload & { key: string };

/** Issue a key, or replace an issued record with a new key when given its editId. */
export async function POST(req: NextRequest) {
  await connection();
  const auth = requireOwner(req);
  if ("error" in auth) return auth.error;
  if (!isIssuer()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) return NextResponse.json({ error: "Enter the licence details" }, { status: 400 });
  const editId = b.editId;
  if (editId !== undefined && (typeof editId !== "string" || !editId)) return NextResponse.json({ error: "Invalid licence ID" }, { status: 400 });
  if (editId !== undefined && b.confirmation !== "REPLACE") {
    return NextResponse.json({ error: "Type REPLACE to confirm the licence change" }, { status: 400 });
  }
  const client = typeof b.client === "string" ? b.client.trim() : "";
  if (!client) return NextResponse.json({ error: "Enter the client's name" }, { status: 400 });
  const ids = MODULES.filter((m) => !m.core && m.available).map((m) => m.id);
  const picked: ModuleId[] = (Array.isArray(b.apps) ? b.apps : []).filter((a: unknown): a is ModuleId => ids.includes(a as ModuleId));
  // A pack only works inside its app, so the licence carries both
  const apps: ModuleId[] = [...new Set(picked.flatMap((a): ModuleId[] => [a, ...(MODULES.find((m) => m.id === a)?.pack ? [MODULES.find((m) => m.id === a)!.pack!.requires] : [])]))];
  if (!apps.length) return NextResponse.json({ error: "Pick at least one app" }, { status: 400 });
  const expires = b.expires;
  if (expires !== undefined) {
    const date = typeof expires === "string" && /^\d{4}-\d{2}-\d{2}$/.test(expires) ? new Date(`${expires}T00:00:00Z`) : null;
    if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== expires) {
      return NextResponse.json({ error: "Enter a valid end date or select No end date" }, { status: 400 });
    }
  }
  const domain = typeof b.domain === "string" ? b.domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") : "";
  if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return NextResponse.json({ error: "Web address should look like crm.client.com" }, { status: 400 });
  const users = Number(b.users) > 0 ? Math.floor(Number(b.users)) : undefined;
  return getDb().transaction(() => {
    const issued = JSON.parse(db.settings.get("licence.issued") || "[]") as IssuedLicence[];
    const index = editId === undefined ? -1 : issued.findIndex((l) => l.id === editId);
    if (editId !== undefined && index === -1) {
      return NextResponse.json({ error: "This licence is no longer in the list. Refresh and select it again." }, { status: 409 });
    }

    const key = issueLicence({ client, apps, expires, domain: domain || undefined, users });
    const result = readLicence(key);
    if (!result.ok) return NextResponse.json({ error: "Couldn't sign the licence" }, { status: 500 });
    const licence = result.licence;
    const record = { ...licence, key };
    if (editId === undefined) issued.unshift(record);
    else issued[index] = record;
    db.settings.set("licence.issued", JSON.stringify(issued.slice(0, 500)));
    const detail = `${client}: ${apps.join(", ")}${expires ? ` until ${expires}` : ""}`;
    audit(auth.user.id, editId === undefined ? "licence.issue" : "licence.edit", editId === undefined ? detail : `${detail} (${editId} → ${licence.id})`);
    return NextResponse.json({ key, licence });
  }).immediate();
}

/** Revoke a key and remove its issued record atomically. */
export async function DELETE(req: NextRequest) {
  await connection();
  const auth = requireOwner(req);
  if ("error" in auth) return auth.error;
  if (!isIssuer()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (typeof body?.id !== "string" || !body.id || body.confirmation !== "DELETE") {
    return NextResponse.json({ error: "Select a licence and type DELETE to confirm" }, { status: 400 });
  }

  const removed = getDb().transaction((id: string) => {
    const issued = JSON.parse(db.settings.get("licence.issued") || "[]") as IssuedLicence[];
    const index = issued.findIndex((l) => l.id === id);
    if (index === -1) return null;
    const [record] = issued.splice(index, 1);
    db.settings.set("licence.issued", JSON.stringify(issued));
    db.settings.set(revokedLicenceSetting(record.id), "1");
    return record;
  }).immediate(body.id);
  if (!removed) return NextResponse.json({ error: "This licence is no longer in the list. Refresh and select it again." }, { status: 409 });

  audit(auth.user.id, "licence.delete", `${removed.client} (${removed.id})`);
  return NextResponse.json({ ok: true });
}
