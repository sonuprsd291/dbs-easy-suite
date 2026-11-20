import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { canSeeLead, seesAllLeads } from "@/lib/access";
import { audit } from "@/lib/audit";
import { cleanAudience, createBroadcast, listBroadcasts, resolveAudience } from "@/lib/broadcast";

/** Broadcasts are for admins and CRM managers: they reach many people at once. */
function gate(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!seesAllLeads(auth.user)) return { error: NextResponse.json({ error: "Only admins and CRM managers can send broadcasts" }, { status: 403 }) };
  return auth;
}

export async function GET(req: NextRequest) {
  const auth = gate(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json(listBroadcasts());
}

/**
 * { audience } with preview: true → how many it reaches (and a few names).
 * { name, template: { name, language, params }, audience } → start sending.
 */
export async function POST(req: NextRequest) {
  const auth = gate(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const audience = cleanAudience(body.audience);
  const { recipients, skipped } = resolveAudience(audience, (l) => canSeeLead(auth.user, l));
  if (body.preview) return NextResponse.json({ count: recipients.length, sample: recipients.slice(0, 5).map((r) => r.name), skipped });

  const t = body.template ?? {};
  if (typeof t.name !== "string" || !/^[a-z0-9_]{1,120}$/.test(t.name)) return NextResponse.json({ error: "Pick an approved template" }, { status: 400 });
  const template = {
    name: t.name, language: typeof t.language === "string" && t.language ? t.language.slice(0, 10) : "en",
    params: (Array.isArray(t.params) ? t.params : []).slice(0, 10).map((x: unknown) => String(x ?? "").slice(0, 300)),
  };
  if (!recipients.length) return NextResponse.json({ error: "Nobody matches these filters" }, { status: 400 });
  if (recipients.length > 5000) return NextResponse.json({ error: "That's over 5,000 people. Narrow the filters and send in smaller batches." }, { status: 400 });
  const name = (typeof body.name === "string" && body.name.trim() ? body.name.trim() : `${t.name} · ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`).slice(0, 80);
  const b = createBroadcast(name, template, audience, recipients, auth.user.id);
  audit(auth.user.id, "whatsapp.broadcast", `${name}: ${recipients.length} people`);
  return NextResponse.json(b, { status: 201 });
}
