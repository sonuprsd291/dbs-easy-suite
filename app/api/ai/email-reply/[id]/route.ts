import { NextRequest, NextResponse } from "next/server";
import db, { getDb } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { userHasApp } from "@/lib/apps";
import { mailboxes, messages, threads } from "@/lib/email-db";
import { trimQuotedText } from "@/lib/email-trim";
import { canSeeThread, notFound, requireEmail } from "@/lib/email-api";
import { aiConfigured, aiError, aiLimited, aiText } from "@/lib/ai-assist";
import { aboutBusiness } from "@/lib/ai-knowledge";

/** POST { hint? } → { text }: a draft reply to this email conversation, built from what is already typed (hint) if anything (no signature; the mailbox adds it). Nothing is sent. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const t = threads.get((await params).id);
  if (!canSeeThread(g.user, t)) return notFound();
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(g.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  // What's already in the reply box: notes or a half-written draft to build on
  const hint = typeof b.hint === "string" ? b.hint.trim().slice(0, 4000) : "";
  // The conversation as the reader sees it: newest 14 messages, quoted history trimmed, who wrote each, files sent, team notes
  const team = new Map(db.user.findAll().map((u: { id: string; name: string }) => [u.id, u.name]));
  const all = messages.ofThread(t!.id);
  const mail = all.slice(-14).map((m) => {
    const who = m.kind === "note" ? `[Internal note by ${m.fromName ?? "a teammate"} — never quote it to the customer]` : m.direction === "inbound" ? `From ${m.fromName ? `${m.fromName} <${m.fromAddr}>` : m.fromAddr}` : `From us (${(m.sentBy && team.get(m.sentBy)) || m.fromName || "our team"})`;
    const files = m.attachments.length ? `\n[Attached: ${m.attachments.map((x) => x.name).join(", ")}]` : "";
    return `${who}, ${m.createdAt.slice(0, 16).replace("T", " ")}:\n${trimQuotedText(m.text).text.trim().slice(0, 3000)}${files}`;
  }).join("\n\n---\n\n");
  const earlier = all.length > 14 ? `(${all.length - 14} earlier messages not shown)\n\n` : "";
  // Who they are, from the CRM and contacts
  const about: string[] = [`Their email: ${t!.peerName ? `${t!.peerName} <${t!.peer}>` : t!.peer}`];
  const box = mailboxes.get(t!.mailboxId);
  if (box) about.push(`We write from: ${box.fromName || box.name} <${box.address}>`);
  try {
    const c = t!.contactId ? db.contact.findById(t!.contactId) : null;
    if (c) about.push(`Contact: ${c.name}${c.company ? `, ${c.company}` : ""}`);
    if (t!.leadId && enabledModules().includes("crm") && userHasApp(g.user, "crm")) {
      const l = getDb().prepare("SELECT l.name, l.company, s.name AS stage FROM Lead l LEFT JOIN Stage s ON s.id = l.stageId WHERE l.id = ?").get(t!.leadId) as { name: string; company: string | null; stage: string | null } | undefined;
      if (l) about.push(`CRM lead: ${l.name}${l.company ? `, ${l.company}` : ""}${l.stage ? ` (stage: ${l.stage})` : ""}`);
    }
  } catch { /* CRM details are a bonus */ }
  if (!mail.trim()) return NextResponse.json({ error: "Nothing to reply to yet" }, { status: 400 });
  try {
    const rules = "Professional, warm and to the point, in the language they wrote in. Start with a greeting using their first name if known. Don't add a signature (it's added automatically). Don't promise prices, dates or facts that aren't in the conversation, in our draft or in the business facts; say you'll check instead. Answer what their latest message actually asks, using what was said earlier in the thread. Reply with the email text only.";
    const text = await aiText(aboutBusiness() + (hint
      ? `Finish our reply to the latest message in this email conversation. Our draft is below: it may be rough notes, keywords or a half-written email. Turn it into the complete reply: keep every point, fact, figure and promise in it, keep its wording where it already reads well, follow its intent and tone, fix grammar, and fill in only what's needed to make it a finished email. Don't add new offers or topics. ${rules}`
      : `Write a reply email to the latest message in this conversation, from our side. ${rules}`),
      `${about.join("\n")}\nSubject: ${t!.subject}\n\n${earlier}${mail}${hint ? `\n\n=== Our draft ===\n${hint}` : ""}`, 1500);
    return NextResponse.json({ text });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
