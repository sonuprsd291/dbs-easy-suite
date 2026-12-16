/**
 * Website form designs for the WordPress plugin (DBS Easy Forms). Auth: X-CRM-Key (same key as /api/leads/inbound).
 * GET → { forms: [{ id, name, version, updatedAt, updatedBy }] }   GET ?id= → { form }
 * PUT { id?, name, design, version?, from? } → { form }             DELETE ?id= → { ok }
 */
import { NextRequest, NextResponse } from "next/server";
import { keyMatches } from "@/lib/inbound";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";
import { acceptsIncoming } from "@/lib/licence";
import { deleteWebForm, getWebForm, listWebForms, putWebForm } from "@/lib/web-forms";

function gate(req: NextRequest) {
  if (!acceptsIncoming("crm")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const k = `inbound|${clientIp(req)}`;
  if (isRateLimited(k, 10)) return NextResponse.json({ error: "Try again later" }, { status: 429 });
  if (keyMatches(req.headers.get("x-crm-key") || req.nextUrl.searchParams.get("key"))) return null;
  recordFailure(k);
  return NextResponse.json({ error: "Invalid or missing API key" }, { status: 401 });
}

export async function GET(req: NextRequest) {
  const denied = gate(req);
  if (denied) return denied;
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const form = getWebForm(id);
    return form ? NextResponse.json({ form }) : NextResponse.json({ error: "Form not found" }, { status: 404 });
  }
  return NextResponse.json({ forms: listWebForms() });
}

export async function PUT(req: NextRequest) {
  const denied = gate(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const r = putWebForm(body);
  return r.ok ? NextResponse.json({ form: r.form }) : NextResponse.json({ error: r.error }, { status: r.status });
}

export async function DELETE(req: NextRequest) {
  const denied = gate(req);
  if (denied) return denied;
  const id = req.nextUrl.searchParams.get("id") || "";
  return deleteWebForm(id) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Form not found" }, { status: 404 });
}
