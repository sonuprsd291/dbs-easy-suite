/** Plain-text pictures of records for AI prompts: only what the person can already see on screen. */
import db, { type Message } from "@/lib/db";

const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");

/** What a message says: its text, a voice note's words, or what kind of file it is. */
export const messageWords = (m: Message) => m.body?.trim() || (m.transcript ? `(voice note) ${m.transcript}` : m.type && m.type !== "text" ? `(${m.type}${m.mediaName ? `: ${m.mediaName}` : ""})` : "");

/** A chat as lines: "[12 Dec 10:30] Customer: …" (internal notes marked as such). */
export function chatLines(msgs: Message[], max = 30) {
  return msgs.slice(-max).map((m) => {
    const who = m.direction === "inbound" ? "Customer" : m.direction === "note" ? "Internal note" : "Us";
    const text = messageWords(m);
    return text ? `[${day(m.createdAt)}] ${who}: ${text.slice(0, 600)}` : "";
  }).filter(Boolean).join("\n");
}

export function leadContext(leadId: string) {
  const l = db.lead.findById(leadId);
  if (!l) return "";
  const stage = db.stage.findById(l.stageId)?.name ?? "";
  const owner = l.assignedTo ? db.user.findById(l.assignedTo)?.name ?? "" : "Unassigned";
  const notes = db.leadNote.list(leadId).slice(0, 15).reverse().map((n) => `[${day(n.createdAt)}] ${n.kind === "system" ? "System" : n.userName || "Team"}: ${n.body.slice(0, 500)}`).join("\n");
  const tasks = db.task.list({ leadId, status: "all" }).slice(0, 10).map((t) => `- ${t.done ? "[done] " : ""}${t.title}${t.dueAt ? ` (due ${day(t.dueAt)})` : ""}`).join("\n");
  const chats = db.conversation.findMany({ leadId }).slice(0, 2).map((c) => chatLines(db.message.findByConversation(c.id), 25)).filter(Boolean).join("\n---\n");
  return [
    `Lead: ${l.name}${l.company ? ` (${l.company})` : ""}`,
    `Stage: ${stage} · Source: ${l.source} · Value: ₹${l.value || 0} · Owner: ${owner}`,
    `Created: ${day(l.createdAt)} · Last update: ${day(l.updatedAt)}${l.nextFollowUpAt ? ` · Next follow-up: ${day(l.nextFollowUpAt)}` : ""}${l.lostReason ? ` · Lost because: ${l.lostReason}` : ""}`,
    l.notes ? `Notes: ${l.notes.slice(0, 1500)}` : "",
    notes ? `Activity (oldest first):\n${notes}` : "",
    tasks ? `Tasks:\n${tasks}` : "",
    chats ? `WhatsApp chat (oldest first):\n${chats}` : "",
  ].filter(Boolean).join("\n\n");
}
