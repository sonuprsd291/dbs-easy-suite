import { NextRequest, NextResponse } from "next/server";
import db, { getDb } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { isEmail, lists } from "@/lib/email-db";
import { bad, notFound, requireEmail } from "@/lib/email-api";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Adds people. One of:
 *  { text: "a@x.com\nRavi Kumar, ravi@y.com" }   pasted or from a CSV (name and email on a line, any order)
 *  { contacts: { label: "Customer" | "" } }       Core contacts (all, or with a label) that have an email
 *  { leads: { stageId: "<id>" | "" } }            CRM leads (all, or in a stage) that have an email
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const l = lists.get((await params).id);
  if (!l) return notFound();
  const b = (await req.json().catch(() => ({}))) as { text?: string; contacts?: { label?: string }; leads?: { stageId?: string } };
  let people: { email: string; name?: string | null; contactId?: string | null }[] = [];
  let bads = 0;
  if (typeof b.text === "string") {
    for (const [i, line] of b.text.split(/\r?\n/).slice(0, 50_000).entries()) {
      if (!line.trim()) continue;
      const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
      const email = cells.find((c) => isEmail(c.replace(/^.*<|>.*$/g, "")))?.replace(/^.*<|>.*$/g, "");
      if (!email) { if (!(i === 0 && /e-?mail/i.test(line))) bads++; continue; }
      const name = cells.find((c) => c && !c.includes("@") && /[a-z]/i.test(c)) ?? (/^(.*?)</.exec(line)?.[1]?.trim() || null);
      people.push({ email, name });
    }
  } else if (b.contacts) {
    const r = db.contact.list({ id: g.user.id, role: "admin" }, { label: b.contacts.label || undefined, limit: 500, offset: 0 });
    let all = r.contacts;
    for (let off = 500; off < r.total; off += 500) all = all.concat(db.contact.list({ id: g.user.id, role: "admin" }, { label: b.contacts.label || undefined, limit: 500, offset: off }).contacts);
    people = all.filter((c) => c.email).map((c) => ({ email: c.email!, name: c.name, contactId: c.id }));
  } else if (b.leads) {
    if (!enabledModules().includes("crm")) return bad("The CRM isn't switched on");
    const rows = getDb().prepare(`SELECT name, email, contactId FROM Lead WHERE email IS NOT NULL AND email <> '' ${b.leads.stageId ? "AND stageId = ?" : ""}`).all(...(b.leads.stageId ? [b.leads.stageId] : [])) as { name: string; email: string; contactId: string | null }[];
    people = rows.map((r) => ({ email: r.email, name: r.name, contactId: r.contactId }));
  } else return bad("Nothing to add");
  const added = lists.add(l.id, people);
  return NextResponse.json({ added, skipped: people.length - added, unreadable: bads, list: lists.get(l.id) });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const l = lists.get((await params).id);
  if (!l) return notFound();
  lists.removeMember(l.id, req.nextUrl.searchParams.get("email") ?? "");
  return NextResponse.json({ ok: true, list: lists.get(l.id) });
}
