/**
 * Custom-field sync for integrations (e.g. the Gravity Forms add-on).
 * Auth: X-CRM-Key (same key as /api/leads/inbound).
 *
 * GET  → list custom fields
 * POST { fields: [{ label, type?, options? }] } → creates the ones that don't exist yet.
 *      Returns one result per field: created | exists | skipped (with reason).
 */
import { NextRequest, NextResponse } from "next/server";
import db, { CUSTOM_FIELD_TYPES, type CustomFieldType } from "@/lib/db";
import { keyMatches } from "@/lib/inbound";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";
import { enabledModules } from "@/lib/licence";
import { cleanOptions, isReservedKey, toFieldKey } from "@/lib/tracking";

const list = () => db.customField.findAll().map(({ key, label, type, options }) => ({ key, label, type, options }));

function gate(req: NextRequest) {
  if (!enabledModules().includes("crm")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const key = `inbound|${clientIp(req)}`;
  if (isRateLimited(key, 10)) return NextResponse.json({ error: "Try again later" }, { status: 429 });
  if (keyMatches(req.headers.get("x-crm-key") || req.nextUrl.searchParams.get("key"))) return null;
  recordFailure(key);
  return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
}

export async function GET(req: NextRequest) {
  const denied = gate(req);
  if (denied) return denied;
  return NextResponse.json({ customFields: list() });
}

export async function POST(req: NextRequest) {
  const denied = gate(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const fields: unknown[] = Array.isArray(body.fields) ? body.fields.slice(0, 100) : [];
  if (!fields.length) return NextResponse.json({ error: "Send { fields: [{ label, type, options }] }" }, { status: 400 });

  const results = fields.map((raw) => {
    const f = (raw ?? {}) as { label?: unknown; type?: unknown; options?: unknown };
    const label = typeof f.label === "string" ? f.label.trim().slice(0, 120) : "";
    if (!label) return { label, status: "skipped", reason: "No label" };
    const key = toFieldKey(label);
    if (!key) return { label, status: "skipped", reason: "Label has no letters or numbers" };
    if (isReservedKey(key)) return { label, key, status: "skipped", reason: "Built-in CRM field — map it under Contact fields" };

    // Match an existing field by key or by label
    const existing = db.customField.findByKey(key) ?? db.customField.findAll().find((c) => toFieldKey(c.label) === key) ?? null;
    if (existing) return { label, key: existing.key, status: "exists" };

    let type: CustomFieldType = CUSTOM_FIELD_TYPES.includes(f.type as CustomFieldType) ? (f.type as CustomFieldType) : "text";
    const options = cleanOptions(f.options);
    if (type === "select" && options.length === 0) type = "text";
    const created = db.customField.create({ key, label, type, options: type === "select" ? options : [] });
    return { label, key: created.key, status: "created" };
  });

  return NextResponse.json({ results, customFields: list() });
}
