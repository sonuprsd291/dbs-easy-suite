import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";

const MAX_ROWS = 5000;
const TEXT_FIELDS = ["company", "phone", "email", "notes", "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm"] as const;

/**
 * Admin: bulk-create leads from a spreadsheet the browser has already parsed.
 * { rows: string[][] (first row = headers), mapping: { <field>: <column index> }, stageId?, assignedTo?, duplicates: "skip"|"create" }
 * Fields: name, company, phone, email, value, source, notes, utm*, and "custom:<key>" for custom fields.
 * Imports don't send ad conversions or notifications.
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const rows: string[][] = Array.isArray(body.rows) ? body.rows : [];
  const mapping: Record<string, number> = body.mapping && typeof body.mapping === "object" ? body.mapping : {};
  if (rows.length < 2) return NextResponse.json({ error: "The file has no data rows" }, { status: 400 });
  if (rows.length - 1 > MAX_ROWS) return NextResponse.json({ error: `Import up to ${MAX_ROWS} rows at a time` }, { status: 400 });
  if (typeof mapping.name !== "number") return NextResponse.json({ error: "Choose which column holds the name" }, { status: 400 });

  const stage = (typeof body.stageId === "string" && db.stage.findById(body.stageId)) || db.stage.first();
  const assignee = typeof body.assignedTo === "string" && db.user.findById(body.assignedTo)?.active ? body.assignedTo : null;
  const customKeys = new Set(db.customField.findAll().map((f) => f.key));
  const skipDup = body.duplicates !== "create";
  const cell = (r: string[], f: string) => (typeof mapping[f] === "number" ? String(r[mapping[f]] ?? "").trim() : "");

  let created = 0, skipped = 0, invalid = 0;
  // Existing leads are loaded once so a big file stays fast
  const seenPhone = new Set<string>(), seenMail = new Set<string>();
  for (const l of db.query<{ phone: string | null; email: string | null }>("SELECT phone, email FROM Lead")) {
    const t = (l.phone ?? "").replace(/\D/g, "").slice(-10);
    if (t.length >= 7) seenPhone.add(t);
    if (l.email) seenMail.add(l.email.trim().toLowerCase());
  }
  for (const r of rows.slice(1)) {
    const name = cell(r, "name");
    if (!name) { invalid++; continue; }
    const phone = cell(r, "phone"), email = cell(r, "email").toLowerCase();
    const tail = phone.replace(/\D/g, "").slice(-10);
    if (skipDup) {
      const dup = (tail.length >= 7 && seenPhone.has(tail)) || (email && seenMail.has(email));
      if (dup) { skipped++; continue; }
    }
    if (tail.length >= 7) seenPhone.add(tail);
    if (email) seenMail.add(email);
    const data: Parameters<typeof db.lead.create>[0] = {
      name: name.slice(0, 200), stageId: stage?.id ?? "new", assignedTo: assignee,
      source: cell(r, "source").slice(0, 60) || "import",
      value: Number(cell(r, "value").replace(/[^\d.-]/g, "")) || 0,
    };
    for (const f of TEXT_FIELDS) { const v = cell(r, f); if (v) (data as Record<string, unknown>)[f] = v.slice(0, f === "notes" ? 5000 : 300); }
    let lead = db.lead.create(data);
    const cv: Record<string, string> = {};
    for (const k of Object.keys(mapping)) if (k.startsWith("custom:") && customKeys.has(k.slice(7))) { const v = cell(r, k); if (v) cv[k.slice(7)] = v; }
    if (Object.keys(cv).length) lead = db.lead.setCustom(lead.id, cv) ?? lead;
    created++;
  }
  audit(auth.user.id, "leads.import", `${created} created, ${skipped} duplicates skipped, ${invalid} rows without a name`);
  return NextResponse.json({ created, skipped, invalid });
}
