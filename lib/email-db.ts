/**
 * DBS Easy Email: mailboxes, the team inbox, marketing lists and campaigns, and automated sequences.
 *
 * Own tables, created on first use. Mailboxes are the business's existing email accounts, connected with their
 * IMAP (reading) and SMTP (sending) login. People and companies link to Core contacts by id; a thread can also
 * point at a CRM lead. Times are ISO strings (UTC).
 */
import crypto from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import db, { getDb } from "@/lib/db";
import { trimQuotedText } from "@/lib/email-trim";
import { parseHandoff, startsFresh, type Handoff } from "./marketing/handoff";

let ready = false;
export function edb() {
  const d = getDb();
  if (ready) return d;
  d.exec(`
    CREATE TABLE IF NOT EXISTS EmailMailbox (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL, fromName TEXT,
      imapHost TEXT, imapPort INTEGER NOT NULL DEFAULT 993, imapSecure INTEGER NOT NULL DEFAULT 1,
      smtpHost TEXT NOT NULL, smtpPort INTEGER NOT NULL DEFAULT 465, smtpSecure INTEGER NOT NULL DEFAULT 1,
      username TEXT NOT NULL, password TEXT NOT NULL, signature TEXT, members TEXT,
      dailyLimit INTEGER NOT NULL DEFAULT 300, perMinute INTEGER NOT NULL DEFAULT 10,
      sync INTEGER NOT NULL DEFAULT 1, lastUid INTEGER NOT NULL DEFAULT 0, uidValidity TEXT, sentFolder TEXT,
      lastSyncAt TEXT, syncError TEXT, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS EmailThread (
      id TEXT PRIMARY KEY, mailboxId TEXT NOT NULL, subject TEXT NOT NULL, subjectKey TEXT NOT NULL,
      peer TEXT NOT NULL, peerName TEXT, contactId TEXT, leadId TEXT, assignedTo TEXT,
      status TEXT NOT NULL DEFAULT 'open', unread INTEGER NOT NULL DEFAULT 0, snippet TEXT,
      lastMessageAt TEXT NOT NULL, lastInboundAt TEXT, createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ethread_box ON EmailThread(mailboxId, lastMessageAt);
    CREATE INDEX IF NOT EXISTS idx_ethread_peer ON EmailThread(peer);
    CREATE TABLE IF NOT EXISTS EmailMessage (
      id TEXT PRIMARY KEY, threadId TEXT NOT NULL, mailboxId TEXT NOT NULL, messageId TEXT, inReplyTo TEXT, refs TEXT,
      direction TEXT NOT NULL, fromAddr TEXT NOT NULL, fromName TEXT, toAddr TEXT, cc TEXT, subject TEXT,
      text TEXT, html TEXT, attachments TEXT, uid INTEGER, sentBy TEXT, status TEXT NOT NULL DEFAULT 'sent', error TEXT,
      kind TEXT NOT NULL DEFAULT 'mail', createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_emsg_thread ON EmailMessage(threadId, createdAt);
    CREATE INDEX IF NOT EXISTS idx_emsg_mid ON EmailMessage(mailboxId, messageId);
    CREATE TABLE IF NOT EXISTS EmailList (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS EmailListMember (
      listId TEXT NOT NULL, email TEXT NOT NULL, name TEXT, contactId TEXT, createdAt TEXT NOT NULL, PRIMARY KEY (listId, email)
    );
    CREATE TABLE IF NOT EXISTS EmailSuppression (email TEXT PRIMARY KEY, reason TEXT NOT NULL, createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS EmailTemplate (id TEXT PRIMARY KEY, name TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS EmailCampaign (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, mailboxId TEXT, subject TEXT NOT NULL, body TEXT NOT NULL,
      listIds TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'draft', scheduledAt TEXT, startedAt TEXT, finishedAt TEXT,
      createdBy TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS EmailRecipient (
      id TEXT PRIMARY KEY, campaignId TEXT, enrollmentId TEXT, email TEXT NOT NULL, name TEXT, contactId TEXT,
      token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'queued', error TEXT,
      sentAt TEXT, openedAt TEXT, opens INTEGER NOT NULL DEFAULT 0, clickedAt TEXT, clicks INTEGER NOT NULL DEFAULT 0, unsubscribedAt TEXT, createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_erec_campaign ON EmailRecipient(campaignId, status);
    CREATE TABLE IF NOT EXISTS EmailSequence (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, mailboxId TEXT, trigger TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]',
      stopOnReply INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 0, watermark TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS EmailEnrollment (
      id TEXT PRIMARY KEY, sequenceId TEXT NOT NULL, email TEXT NOT NULL, name TEXT, contactId TEXT, leadId TEXT, invoiceId TEXT,
      step INTEGER NOT NULL DEFAULT 0, nextAt TEXT, status TEXT NOT NULL DEFAULT 'active', reason TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_eenrol_due ON EmailEnrollment(status, nextAt);
    CREATE INDEX IF NOT EXISTS idx_eenrol_seq ON EmailEnrollment(sequenceId, email);
  `);
  // Read receipts on inbox mail: a pixel token per sent message, and when it was first opened
  const msgCols = (d.prepare("PRAGMA table_info(EmailMessage)").all() as { name: string }[]).map((c) => c.name);
  if (!msgCols.includes("readToken")) d.exec("ALTER TABLE EmailMessage ADD COLUMN readToken TEXT");
  if (!msgCols.includes("openedAt")) d.exec("ALTER TABLE EmailMessage ADD COLUMN openedAt TEXT");
  if (!msgCols.includes("opens")) d.exec("ALTER TABLE EmailMessage ADD COLUMN opens INTEGER NOT NULL DEFAULT 0");
  d.exec("CREATE INDEX IF NOT EXISTS idx_emsg_read ON EmailMessage(readToken)");
  // Replies and bounces come back quoting the Message-ID we sent; segments are live audiences (lib/marketing/segments.ts)
  const cols = (t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  const rec = cols("EmailRecipient"), camp = cols("EmailCampaign");
  for (const c of ["messageId", "repliedAt", "bouncedAt"]) if (!rec.includes(c)) d.exec(`ALTER TABLE EmailRecipient ADD COLUMN ${c} TEXT`);
  if (!camp.includes("segmentIds")) d.exec("ALTER TABLE EmailCampaign ADD COLUMN segmentIds TEXT NOT NULL DEFAULT '[]'");
  if (!camp.includes("note")) d.exec("ALTER TABLE EmailCampaign ADD COLUMN note TEXT");
  d.exec("CREATE INDEX IF NOT EXISTS idx_erec_mid ON EmailRecipient(messageId)");
  // Subject tests, sending again to people who didn't open, and the weekly limit (looked up by address)
  // Carrying on in the WhatsApp app when a series ends unanswered (lib/marketing/journeys.ts)
  if (!cols("EmailSequence").includes("handoff")) d.exec("ALTER TABLE EmailSequence ADD COLUMN handoff TEXT");
  for (const [c, t] of [["handedAt", "TEXT"], ["passed", "INTEGER"], ["untilPaid", "INTEGER NOT NULL DEFAULT 0"]]) if (!cols("EmailEnrollment").includes(c)) d.exec(`ALTER TABLE EmailEnrollment ADD COLUMN ${c} ${t}`);
  if (!rec.includes("variant")) d.exec("ALTER TABLE EmailRecipient ADD COLUMN variant TEXT");
  for (const c of ["ab", "abWinner", "abDecideAt", "resendOf"]) if (!camp.includes(c)) d.exec(`ALTER TABLE EmailCampaign ADD COLUMN ${c} TEXT`);
  d.exec("CREATE INDEX IF NOT EXISTS idx_erec_person ON EmailRecipient(email, sentAt)");
  ready = true;
  return d;
}

const now = () => new Date().toISOString();
export const cleanAddr = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
export const isEmail = (e: string) => /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z0-9-]{2,}$/i.test(e.trim());
/** "Re: Fwd: Hello" → "hello", to match replies to their thread */
export const subjectKey = (s: string | null | undefined) => (s ?? "").replace(/^\s*((re|fw|fwd|aw|wg)\s*(\[\d+\])?\s*:\s*)+/i, "").trim().toLowerCase().slice(0, 200);

// ── mailboxes ────────────────────────────────────────────────────────────────

export type Mailbox = {
  id: string; name: string; address: string; fromName: string | null;
  imapHost: string | null; imapPort: number; imapSecure: boolean; smtpHost: string; smtpPort: number; smtpSecure: boolean;
  username: string; password: string; signature: string | null; members: string[] | null;
  dailyLimit: number; perMinute: number; sync: boolean; lastUid: number; uidValidity: string | null; sentFolder: string | null;
  lastSyncAt: string | null; syncError: string | null; createdAt: string;
};
type MailboxRow = Omit<Mailbox, "imapSecure" | "smtpSecure" | "sync" | "members"> & { imapSecure: number; smtpSecure: number; sync: number; members: string | null };
const toMailbox = (r: MailboxRow): Mailbox => ({
  ...r, imapSecure: !!r.imapSecure, smtpSecure: !!r.smtpSecure, sync: !!r.sync,
  members: r.members ? (JSON.parse(r.members) as string[]) : null,
});
/** What the browser sees: never the password */
export const publicMailbox = (m: Mailbox) => { const { password, ...rest } = m; return { ...rest, hasPassword: !!password }; };
export type MailboxInput = Partial<Omit<Mailbox, "id" | "createdAt" | "lastUid" | "uidValidity" | "lastSyncAt" | "syncError">>;

export const mailboxes = {
  all: (): Mailbox[] => (edb().prepare("SELECT * FROM EmailMailbox ORDER BY createdAt").all() as MailboxRow[]).map(toMailbox),
  get: (id: string): Mailbox | null => { const r = edb().prepare("SELECT * FROM EmailMailbox WHERE id = ?").get(id) as MailboxRow | undefined; return r ? toMailbox(r) : null; },
  create(v: MailboxInput & Pick<Mailbox, "name" | "address" | "smtpHost" | "username" | "password">): Mailbox {
    const id = createId();
    edb().prepare(`INSERT INTO EmailMailbox (id, name, address, fromName, imapHost, imapPort, imapSecure, smtpHost, smtpPort, smtpSecure, username, password, signature, members, dailyLimit, perMinute, sync, createdAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, v.name, cleanAddr(v.address), v.fromName ?? null, v.imapHost ?? null, v.imapPort ?? 993, v.imapSecure === false ? 0 : 1,
      v.smtpHost, v.smtpPort ?? 465, v.smtpSecure === false ? 0 : 1, v.username, v.password, v.signature ?? null, v.members ? JSON.stringify(v.members) : null,
      v.dailyLimit ?? 300, v.perMinute ?? 10, v.sync === false ? 0 : 1, now());
    return this.get(id)!;
  },
  update(id: string, v: MailboxInput) {
    const cols: string[] = [], vals: unknown[] = [];
    for (const [k, val] of Object.entries(v)) {
      if (val === undefined) continue;
      cols.push(`${k} = ?`);
      vals.push(k === "members" ? (val ? JSON.stringify(val) : null) : typeof val === "boolean" ? (val ? 1 : 0) : k === "address" ? cleanAddr(val as string) : val);
    }
    if (cols.length) edb().prepare(`UPDATE EmailMailbox SET ${cols.join(", ")} WHERE id = ?`).run(...vals, id);
  },
  setSync(id: string, s: { lastUid?: number; uidValidity?: string | null; sentFolder?: string | null; error?: string | null }) {
    const m = this.get(id); if (!m) return;
    edb().prepare("UPDATE EmailMailbox SET lastUid = ?, uidValidity = ?, sentFolder = ?, lastSyncAt = ?, syncError = ? WHERE id = ?")
      .run(s.lastUid ?? m.lastUid, s.uidValidity === undefined ? m.uidValidity : s.uidValidity, s.sentFolder === undefined ? m.sentFolder : s.sentFolder, now(), s.error ?? null, id);
  },
  remove(id: string) {
    const d = edb();
    d.transaction(() => {
      d.prepare("DELETE FROM EmailMessage WHERE mailboxId = ?").run(id);
      d.prepare("DELETE FROM EmailThread WHERE mailboxId = ?").run(id);
      d.prepare("DELETE FROM EmailMailbox WHERE id = ?").run(id);
    })();
  },
  /** Mail sent from this box since midnight UTC-ish (last 24 hours), for the daily cap */
  sentToday: (id: string) => (edb().prepare("SELECT COUNT(*) AS n FROM EmailMessage WHERE mailboxId = ? AND direction = 'outbound' AND createdAt > ?").get(id, new Date(Date.now() - 86_400_000).toISOString()) as { n: number }).n
    + (edb().prepare("SELECT COUNT(*) AS n FROM EmailRecipient r WHERE r.sentAt > ? AND r.status IN ('sent','bounced') AND (r.campaignId IN (SELECT id FROM EmailCampaign WHERE mailboxId = ?) OR r.enrollmentId IN (SELECT e.id FROM EmailEnrollment e JOIN EmailSequence s ON s.id = e.sequenceId WHERE s.mailboxId = ?))")
      .get(new Date(Date.now() - 86_400_000).toISOString(), id, id) as { n: number }).n,
};

// ── inbox ────────────────────────────────────────────────────────────────────

export type Attachment = { name: string; mime: string; size: number; file: string };
export type Thread = {
  id: string; mailboxId: string; subject: string; subjectKey: string; peer: string; peerName: string | null; contactId: string | null; leadId: string | null;
  assignedTo: string | null; status: "open" | "closed"; unread: number; snippet: string | null; lastMessageAt: string; lastInboundAt: string | null; createdAt: string;
};
export type EmailMessage = {
  id: string; threadId: string; mailboxId: string; messageId: string | null; inReplyTo: string | null; refs: string | null;
  direction: "inbound" | "outbound"; fromAddr: string; fromName: string | null; toAddr: string | null; cc: string | null; subject: string | null;
  text: string | null; html: string | null; attachments: Attachment[]; uid: number | null; sentBy: string | null; status: string; error: string | null;
  kind: "mail" | "note"; createdAt: string; openedAt?: string | null; opens?: number;
};
type MsgRow = Omit<EmailMessage, "attachments"> & { attachments: string | null };
const toMsg = ({ readToken: _t, ...r }: MsgRow & { readToken?: string | null }): EmailMessage => ({ ...r, attachments: r.attachments ? (JSON.parse(r.attachments) as Attachment[]) : [] }); // eslint-disable-line @typescript-eslint/no-unused-vars

/** The Core contact and the newest CRM lead with this email, if any */
export function whoIs(email: string): { contactId: string | null; leadId: string | null } {
  const e = cleanAddr(email);
  let contactId: string | null = null, leadId: string | null = null;
  try { contactId = db.contact.findMatch(null, e)?.id ?? null; } catch { /* no contacts yet */ }
  try { leadId = (getDb().prepare("SELECT id FROM Lead WHERE lower(trim(email)) = ? ORDER BY createdAt DESC LIMIT 1").get(e) as { id: string } | undefined)?.id ?? null; } catch { /* no CRM */ }
  return { contactId, leadId };
}

export const threads = {
  get: (id: string) => (edb().prepare("SELECT * FROM EmailThread WHERE id = ?").get(id) as Thread | undefined) ?? null,
  /** The thread a message belongs to: by its In-Reply-To / References, else the same subject with the same person in the last 30 days */
  find(mailboxId: string, peer: string, subject: string, refIds: string[]): Thread | null {
    const d = edb();
    for (const ref of refIds.filter(Boolean).slice(-20).reverse()) {
      const r = d.prepare("SELECT threadId FROM EmailMessage WHERE mailboxId = ? AND messageId = ? LIMIT 1").get(mailboxId, ref) as { threadId: string } | undefined;
      if (r) return this.get(r.threadId);
    }
    const key = subjectKey(subject);
    if (!key) return null;
    return (d.prepare("SELECT * FROM EmailThread WHERE mailboxId = ? AND peer = ? AND subjectKey = ? AND lastMessageAt > ? ORDER BY lastMessageAt DESC LIMIT 1")
      .get(mailboxId, cleanAddr(peer), key, new Date(Date.now() - 30 * 86_400_000).toISOString()) as Thread | undefined) ?? null;
  },
  create(mailboxId: string, peer: string, peerName: string | null, subject: string, at: string): Thread {
    const id = createId();
    const who = whoIs(peer);
    edb().prepare("INSERT INTO EmailThread (id, mailboxId, subject, subjectKey, peer, peerName, contactId, leadId, status, unread, lastMessageAt, createdAt) VALUES (?,?,?,?,?,?,?,?, 'open', 0, ?, ?)")
      .run(id, mailboxId, (subject || "(no subject)").slice(0, 300), subjectKey(subject), cleanAddr(peer), peerName, who.contactId, who.leadId, at, now());
    return this.get(id)!;
  },
  list(o: { mailboxIds: string[]; status?: "open" | "closed" | "all"; assigned?: string | "none" | null; q?: string; limit?: number; offset?: number }) {
    if (!o.mailboxIds.length) return [];
    const where = [`mailboxId IN (${o.mailboxIds.map(() => "?").join(",")})`], args: unknown[] = [...o.mailboxIds];
    if (o.status && o.status !== "all") { where.push("status = ?"); args.push(o.status); }
    if (o.assigned === "none") where.push("assignedTo IS NULL");
    else if (o.assigned) { where.push("assignedTo = ?"); args.push(o.assigned); }
    if (o.q) {
      where.push("(subject LIKE ? OR peer LIKE ? OR peerName LIKE ? OR id IN (SELECT threadId FROM EmailMessage WHERE text LIKE ?))");
      const like = `%${o.q}%`; args.push(like, like, like, like);
    }
    return edb().prepare(`SELECT * FROM EmailThread WHERE ${where.join(" AND ")} ORDER BY lastMessageAt DESC LIMIT ? OFFSET ?`).all(...args, o.limit ?? 50, o.offset ?? 0) as Thread[];
  },
  counts(mailboxIds: string[], me: string) {
    if (!mailboxIds.length) return { open: 0, mine: 0, unassigned: 0, unread: 0 };
    const inBox = `mailboxId IN (${mailboxIds.map(() => "?").join(",")})`;
    return edb().prepare(`SELECT
      SUM(status = 'open') AS open, SUM(status = 'open' AND assignedTo = ?) AS mine, SUM(status = 'open' AND assignedTo IS NULL) AS unassigned, SUM(unread > 0) AS unread
      FROM EmailThread WHERE ${inBox}`).get(me, ...mailboxIds) as { open: number; mine: number; unassigned: number; unread: number };
  },
  update(id: string, v: Partial<Pick<Thread, "assignedTo" | "status" | "unread" | "contactId" | "leadId">>) {
    const cols = Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined);
    if (cols.length) edb().prepare(`UPDATE EmailThread SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).run(...cols.map((c) => (v as Record<string, unknown>)[c]), id);
  },
  remove(id: string) { const d = edb(); d.transaction(() => { d.prepare("DELETE FROM EmailMessage WHERE threadId = ?").run(id); d.prepare("DELETE FROM EmailThread WHERE id = ?").run(id); })(); },
  forPeople: (emails: string[]) => emails.length
    ? edb().prepare(`SELECT * FROM EmailThread WHERE peer IN (${emails.map(() => "?").join(",")}) ORDER BY lastMessageAt DESC LIMIT 50`).all(...emails.map(cleanAddr)) as Thread[] : [],
};

export const messages = {
  ofThread: (threadId: string) => (edb().prepare("SELECT * FROM EmailMessage WHERE threadId = ? ORDER BY createdAt").all(threadId) as MsgRow[]).map(toMsg),
  get: (id: string) => { const r = edb().prepare("SELECT * FROM EmailMessage WHERE id = ?").get(id) as MsgRow | undefined; return r ? toMsg(r) : null; },
  exists: (mailboxId: string, messageId: string | null) => !!messageId && !!edb().prepare("SELECT 1 FROM EmailMessage WHERE mailboxId = ? AND messageId = ? LIMIT 1").get(mailboxId, messageId),
  add(t: Thread, m: Omit<EmailMessage, "id" | "threadId" | "mailboxId" | "attachments"> & { attachments?: Attachment[] }, opts: { quiet?: boolean } = {}): EmailMessage {
    const id = createId();
    const d = edb();
    d.prepare(`INSERT INTO EmailMessage (id, threadId, mailboxId, messageId, inReplyTo, refs, direction, fromAddr, fromName, toAddr, cc, subject, text, html, attachments, uid, sentBy, status, error, kind, createdAt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, t.id, t.mailboxId, m.messageId, m.inReplyTo, m.refs, m.direction, cleanAddr(m.fromAddr), m.fromName, m.toAddr, m.cc, m.subject,
      m.text, m.html, m.attachments?.length ? JSON.stringify(m.attachments) : null, m.uid, m.sentBy, m.status, m.error, m.kind, m.createdAt);
    if (m.kind === "mail") {
      const snippet = trimQuotedText(m.text).text.replace(/\s+/g, " ").trim().slice(0, 160);
      const inbound = m.direction === "inbound";
      d.prepare(`UPDATE EmailThread SET snippet = ?, lastMessageAt = MAX(lastMessageAt, ?), unread = unread + ?, lastInboundAt = CASE WHEN ? THEN MAX(COALESCE(lastInboundAt, ''), ?) ELSE lastInboundAt END,
        status = CASE WHEN ? THEN 'open' ELSE status END WHERE id = ?`).run(snippet, m.createdAt, inbound && !opts.quiet ? 1 : 0, inbound ? 1 : 0, m.createdAt, inbound && !opts.quiet ? 1 : 0, t.id);
    }
    return this.get(id)!;
  },
  setStatus: (id: string, status: string, error: string | null = null) => edb().prepare("UPDATE EmailMessage SET status = ?, error = ? WHERE id = ?").run(status, error, id),
  setReadToken: (id: string, token: string) => edb().prepare("UPDATE EmailMessage SET readToken = ? WHERE id = ?").run(token, id),
  /** A read-receipt pixel was loaded. Loads in the first seconds after sending are mail servers scanning it, not the reader. */
  opened(token: string): boolean {
    const r = edb().prepare("SELECT id, createdAt FROM EmailMessage WHERE readToken = ?").get(token) as { id: string; createdAt: string } | undefined;
    if (!r) return false;
    if (Date.now() - new Date(r.createdAt).getTime() > 15_000) edb().prepare("UPDATE EmailMessage SET opens = opens + 1, openedAt = COALESCE(openedAt, ?) WHERE id = ?").run(now(), r.id);
    return true;
  },
};

// ── marketing ────────────────────────────────────────────────────────────────

export type List = { id: string; name: string; description: string | null; createdAt: string; members?: number };
export const lists = {
  all: () => edb().prepare("SELECT l.*, (SELECT COUNT(*) FROM EmailListMember m WHERE m.listId = l.id) AS members FROM EmailList l ORDER BY l.createdAt DESC").all() as List[],
  get: (id: string) => (edb().prepare("SELECT l.*, (SELECT COUNT(*) FROM EmailListMember m WHERE m.listId = l.id) AS members FROM EmailList l WHERE id = ?").get(id) as List | undefined) ?? null,
  create(name: string, description: string | null) { const id = createId(); edb().prepare("INSERT INTO EmailList (id, name, description, createdAt) VALUES (?,?,?,?)").run(id, name, description, now()); return this.get(id)!; },
  update: (id: string, name: string, description: string | null) => edb().prepare("UPDATE EmailList SET name = ?, description = ? WHERE id = ?").run(name, description, id),
  remove(id: string) { const d = edb(); d.transaction(() => { d.prepare("DELETE FROM EmailListMember WHERE listId = ?").run(id); d.prepare("DELETE FROM EmailList WHERE id = ?").run(id); })(); },
  members: (id: string, q = "", limit = 200, offset = 0) => edb().prepare(`SELECT m.*, s.reason AS suppressed FROM EmailListMember m LEFT JOIN EmailSuppression s ON s.email = m.email
    WHERE m.listId = ? AND (m.email LIKE ? OR COALESCE(m.name, '') LIKE ?) ORDER BY m.createdAt DESC LIMIT ? OFFSET ?`).all(id, `%${q}%`, `%${q}%`, limit, offset) as { listId: string; email: string; name: string | null; contactId: string | null; createdAt: string; suppressed: string | null }[],
  /** Adds people (skipping bad addresses and ones already on it). Returns how many were added. */
  add(id: string, people: { email: string; name?: string | null; contactId?: string | null }[]): number {
    const d = edb();
    const ins = d.prepare("INSERT OR IGNORE INTO EmailListMember (listId, email, name, contactId, createdAt) VALUES (?,?,?,?,?)");
    let n = 0;
    d.transaction(() => { for (const p of people) { const e = cleanAddr(p.email); if (isEmail(e)) n += ins.run(id, e, p.name?.trim() || null, p.contactId ?? null, now()).changes; } })();
    return n;
  },
  removeMember: (id: string, email: string) => edb().prepare("DELETE FROM EmailListMember WHERE listId = ? AND email = ?").run(id, cleanAddr(email)),
};

export const suppression = {
  has: (email: string) => !!edb().prepare("SELECT 1 FROM EmailSuppression WHERE email = ?").get(cleanAddr(email)),
  add: (email: string, reason: "unsubscribed" | "bounced" | "complained" | "manual") => edb().prepare("INSERT OR REPLACE INTO EmailSuppression (email, reason, createdAt) VALUES (?,?,?)").run(cleanAddr(email), reason, now()),
  remove: (email: string) => edb().prepare("DELETE FROM EmailSuppression WHERE email = ?").run(cleanAddr(email)),
  all: (q = "") => edb().prepare("SELECT * FROM EmailSuppression WHERE email LIKE ? ORDER BY createdAt DESC LIMIT 500").all(`%${q}%`) as { email: string; reason: string; createdAt: string }[],
};

export type Template = { id: string; name: string; subject: string; body: string; createdAt: string; updatedAt: string };
export const templates = {
  all: () => edb().prepare("SELECT * FROM EmailTemplate ORDER BY updatedAt DESC").all() as Template[],
  get: (id: string) => (edb().prepare("SELECT * FROM EmailTemplate WHERE id = ?").get(id) as Template | undefined) ?? null,
  save(v: { id?: string; name: string; subject: string; body: string }): Template {
    const id = v.id ?? createId();
    if (v.id && this.get(v.id)) edb().prepare("UPDATE EmailTemplate SET name = ?, subject = ?, body = ?, updatedAt = ? WHERE id = ?").run(v.name, v.subject, v.body, now(), id);
    else edb().prepare("INSERT INTO EmailTemplate (id, name, subject, body, createdAt, updatedAt) VALUES (?,?,?,?,?,?)").run(id, v.name, v.subject, v.body, now(), now());
    return this.get(id)!;
  },
  remove: (id: string) => edb().prepare("DELETE FROM EmailTemplate WHERE id = ?").run(id),
};

/** A subject test: `percent` of the people get one of the two subjects, then after `hours` the rest get the better one */
export type AbTest = { subjectB: string; percent: number; hours: number; metric: "opened" | "clicked" };
export type CampaignStatus = "draft" | "scheduled" | "sending" | "paused" | "sent";
export type Campaign = {
  id: string; name: string; mailboxId: string | null; subject: string; body: string; listIds: string[]; segmentIds: string[]; status: CampaignStatus;
  /** Why it's waiting or was paused by itself */
  note: string | null;
  ab: AbTest | null; abWinner: "a" | "b" | null; abDecideAt: string | null;
  /** Goes to the people who got this campaign and didn't open it, instead of to lists and segments */
  resendOf: string | null;
  scheduledAt: string | null; startedAt: string | null; finishedAt: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
};
type CampaignRow = Omit<Campaign, "listIds" | "segmentIds" | "ab"> & { listIds: string; segmentIds: string; ab: string | null };
const toCampaign = (r: CampaignRow): Campaign => ({ ...r, listIds: JSON.parse(r.listIds || "[]") as string[], segmentIds: JSON.parse(r.segmentIds || "[]") as string[], ab: r.ab ? (JSON.parse(r.ab) as AbTest) : null });
export type Stats = { total: number; queued: number; held: number; sent: number; failed: number; skipped: number; opened: number; clicked: number; unsubscribed: number; replied: number; bounced: number };
const STATS_SQL = `COUNT(*) AS total, SUM(status = 'queued') AS queued, SUM(status = 'held') AS held, SUM(status IN ('sent','bounced')) AS sent, SUM(status = 'failed') AS failed, SUM(status = 'skipped') AS skipped,
  SUM(openedAt IS NOT NULL) AS opened, SUM(clickedAt IS NOT NULL) AS clicked, SUM(unsubscribedAt IS NOT NULL) AS unsubscribed,
  SUM(repliedAt IS NOT NULL) AS replied, SUM(status = 'bounced') AS bounced`;
const zeroStats = (s: Partial<Stats>): Stats => ({ total: s.total ?? 0, queued: s.queued ?? 0, held: s.held ?? 0, sent: s.sent ?? 0, failed: s.failed ?? 0, skipped: s.skipped ?? 0, opened: s.opened ?? 0, clicked: s.clicked ?? 0, unsubscribed: s.unsubscribed ?? 0, replied: s.replied ?? 0, bounced: s.bounced ?? 0 });

export const campaigns = {
  all: () => (edb().prepare("SELECT * FROM EmailCampaign ORDER BY createdAt DESC").all() as CampaignRow[]).map(toCampaign),
  get: (id: string) => { const r = edb().prepare("SELECT * FROM EmailCampaign WHERE id = ?").get(id) as CampaignRow | undefined; return r ? toCampaign(r) : null; },
  save(v: Partial<Campaign> & { name: string; subject: string; body: string }, by: string | null): Campaign {
    const id = v.id ?? createId();
    if (v.id && this.get(v.id)) {
      edb().prepare("UPDATE EmailCampaign SET name = ?, mailboxId = ?, subject = ?, body = ?, listIds = ?, segmentIds = ?, ab = ?, resendOf = ?, scheduledAt = ?, updatedAt = ? WHERE id = ?")
        .run(v.name, v.mailboxId ?? null, v.subject, v.body, JSON.stringify(v.listIds ?? []), JSON.stringify(v.segmentIds ?? []), v.ab ? JSON.stringify(v.ab) : null, v.resendOf ?? null, v.scheduledAt ?? null, now(), id);
    } else {
      edb().prepare("INSERT INTO EmailCampaign (id, name, mailboxId, subject, body, listIds, segmentIds, ab, resendOf, status, scheduledAt, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?, 'draft', ?,?,?,?)")
        .run(id, v.name, v.mailboxId ?? null, v.subject, v.body, JSON.stringify(v.listIds ?? []), JSON.stringify(v.segmentIds ?? []), v.ab ? JSON.stringify(v.ab) : null, v.resendOf ?? null, v.scheduledAt ?? null, by, now(), now());
    }
    return this.get(id)!;
  },
  setStatus(id: string, status: CampaignStatus, extra: { scheduledAt?: string | null } = {}) {
    const c = this.get(id); if (!c) return;
    edb().prepare("UPDATE EmailCampaign SET status = ?, scheduledAt = ?, startedAt = ?, finishedAt = ?, updatedAt = ? WHERE id = ?").run(status,
      extra.scheduledAt === undefined ? c.scheduledAt : extra.scheduledAt, status === "sending" && !c.startedAt ? now() : c.startedAt, status === "sent" ? now() : c.finishedAt, now(), id);
  },
  setNote: (id: string, note: string | null) => edb().prepare("UPDATE EmailCampaign SET note = ? WHERE id = ? AND note IS NOT ?").run(note, id, note),
  remove(id: string) { const d = edb(); d.transaction(() => { d.prepare("DELETE FROM EmailRecipient WHERE campaignId = ?").run(id); d.prepare("DELETE FROM EmailCampaign WHERE id = ?").run(id); })(); },
  stats: (id: string): Stats => zeroStats(edb().prepare(`SELECT ${STATS_SQL} FROM EmailRecipient WHERE campaignId = ?`).get(id) as Partial<Stats>),
  setDecideAt: (id: string, at: string) => edb().prepare("UPDATE EmailCampaign SET abDecideAt = ? WHERE id = ?").run(at, id),
  /** Everyone who was waiting for the test gets the winning subject. They're marked "rest" so the two sides stay comparable. */
  setWinner(id: string, winner: "a" | "b") {
    const d = edb();
    d.transaction(() => {
      d.prepare("UPDATE EmailCampaign SET abWinner = ?, updatedAt = ? WHERE id = ?").run(winner, now(), id);
      d.prepare("UPDATE EmailRecipient SET status = 'queued', variant = 'rest' WHERE campaignId = ? AND status = 'held'").run(id);
    })();
  },
  variantStats: (id: string): { a: Stats; b: Stats } => {
    const of = (v: string) => zeroStats(edb().prepare(`SELECT ${STATS_SQL} FROM EmailRecipient WHERE campaignId = ? AND variant = ?`).get(id, v) as Partial<Stats>);
    return { a: of("a"), b: of("b") };
  },
  /** People who got it and neither opened nor clicked it */
  notOpened: (id: string) => edb().prepare("SELECT email, name, contactId FROM EmailRecipient WHERE campaignId = ? AND status = 'sent' AND openedAt IS NULL AND clickedAt IS NULL").all(id) as { email: string; name: string | null; contactId: string | null }[],
  recipients: (id: string, filter: string, limit = 200) => edb().prepare(`SELECT * FROM EmailRecipient WHERE campaignId = ? ${filter === "opened" ? "AND openedAt IS NOT NULL" : filter === "clicked" ? "AND clickedAt IS NOT NULL" : filter === "replied" ? "AND repliedAt IS NOT NULL" : filter === "failed" ? "AND status IN ('failed','skipped','bounced')" : filter === "unsubscribed" ? "AND unsubscribedAt IS NOT NULL" : ""} ORDER BY COALESCE(sentAt, createdAt) DESC LIMIT ?`).all(id, limit) as Recipient[],
};

export type Recipient = {
  id: string; campaignId: string | null; enrollmentId: string | null; email: string; name: string | null; contactId: string | null; token: string; status: string; error: string | null;
  sentAt: string | null; openedAt: string | null; opens: number; clickedAt: string | null; clicks: number; unsubscribedAt: string | null; createdAt: string;
  messageId: string | null; repliedAt: string | null; bouncedAt: string | null;
  /** Subject test: "a" or "b" while testing, "rest" for those who got the winner */
  variant: string | null;
};
export const newToken = () => crypto.randomBytes(18).toString("base64url");
export const recipients = {
  byToken: (t: string) => (edb().prepare("SELECT * FROM EmailRecipient WHERE token = ?").get(t) as Recipient | undefined) ?? null,
  add(v: { campaignId?: string | null; enrollmentId?: string | null; email: string; name: string | null; contactId: string | null; status?: string; variant?: string | null }): Recipient {
    const id = createId();
    edb().prepare("INSERT INTO EmailRecipient (id, campaignId, enrollmentId, email, name, contactId, token, status, variant, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, v.campaignId ?? null, v.enrollmentId ?? null, cleanAddr(v.email), v.name, v.contactId, newToken(), v.status ?? "queued", v.variant ?? null, now());
    return edb().prepare("SELECT * FROM EmailRecipient WHERE id = ?").get(id) as Recipient;
  },
  queued: (campaignId: string, limit: number) => edb().prepare("SELECT * FROM EmailRecipient WHERE campaignId = ? AND status = 'queued' ORDER BY createdAt, rowid LIMIT ?").all(campaignId, limit) as Recipient[],
  /** Campaign emails each address got in the last 7 days (automated emails don't count) */
  weekly(email?: string): Map<string, number> {
    const rows = edb().prepare(`SELECT email, COUNT(*) AS n FROM EmailRecipient WHERE campaignId IS NOT NULL AND status IN ('sent','bounced') AND sentAt > ? ${email ? "AND email = ?" : ""} GROUP BY email`)
      .all(new Date(Date.now() - 7 * 86_400_000).toISOString(), ...(email ? [cleanAddr(email)] : [])) as { email: string; n: number }[];
    return new Map(rows.map((r) => [r.email, r.n]));
  },
  done: (id: string, status: "sent" | "failed" | "skipped", error: string | null = null, messageId: string | null = null) =>
    edb().prepare("UPDATE EmailRecipient SET status = ?, error = ?, messageId = ?, sentAt = CASE WHEN ? = 'sent' THEN ? ELSE sentAt END WHERE id = ?").run(status, error, messageId, status, now(), id),
  /** The marketing email one of these Message-IDs belongs to */
  byMessageIds(ids: string[]): Recipient | null {
    for (const id of ids.slice(-30).reverse()) { const r = edb().prepare("SELECT * FROM EmailRecipient WHERE messageId = ?").get(id) as Recipient | undefined; if (r) return r; }
    return null;
  },
  replied: (id: string, at: string) => edb().prepare("UPDATE EmailRecipient SET repliedAt = COALESCE(repliedAt, ?), openedAt = COALESCE(openedAt, ?) WHERE id = ?").run(at, at, id),
  bounced: (id: string, reason: string) => edb().prepare("UPDATE EmailRecipient SET status = 'bounced', error = ?, bouncedAt = COALESCE(bouncedAt, ?) WHERE id = ?").run(reason, now(), id),
  remove: (id: string) => edb().prepare("DELETE FROM EmailRecipient WHERE id = ?").run(id),
  opened: (id: string) => edb().prepare("UPDATE EmailRecipient SET opens = opens + 1, openedAt = COALESCE(openedAt, ?) WHERE id = ?").run(now(), id),
  clicked: (id: string) => edb().prepare("UPDATE EmailRecipient SET clicks = clicks + 1, clickedAt = COALESCE(clickedAt, ?), openedAt = COALESCE(openedAt, ?) WHERE id = ?").run(now(), now(), id),
  unsubscribed: (id: string) => edb().prepare("UPDATE EmailRecipient SET unsubscribedAt = COALESCE(unsubscribedAt, ?) WHERE id = ?").run(now(), id),
};

// ── sequences ────────────────────────────────────────────────────────────────

export type TriggerType = "manual" | "lead_created" | "lead_stage" | "contact_label" | "invoice_sent" | "invoice_overdue";
export type Trigger = { type: TriggerType; value?: string | null };
export type Step = { id: string; wait: number; unit: "hours" | "days"; subject: string; body: string };
export type Sequence = {
  id: string; name: string; mailboxId: string | null; trigger: Trigger; steps: Step[]; stopOnReply: boolean; active: boolean; handoff: Handoff | null;
  watermark: string | null; createdAt: string; updatedAt: string;
};
type SequenceRow = Omit<Sequence, "trigger" | "steps" | "stopOnReply" | "active" | "handoff"> & { handoff: string | null; trigger: string; steps: string; stopOnReply: number; active: number };
const toSequence = (r: SequenceRow): Sequence => ({ ...r, trigger: JSON.parse(r.trigger) as Trigger, steps: JSON.parse(r.steps || "[]") as Step[], stopOnReply: !!r.stopOnReply, active: !!r.active, handoff: parseHandoff(r.handoff) });
export type Enrollment = {
  id: string; sequenceId: string; email: string; name: string | null; contactId: string | null; leadId: string | null; invoiceId: string | null;
  step: number; nextAt: string | null; status: "active" | "done" | "stopped"; reason: string | null; createdAt: string; updatedAt: string;
  /** `passed` = carried on in WhatsApp; `untilPaid` = came from an overdue invoice's series, so stops once it's paid */
  handedAt: string | null; passed: number | null; untilPaid: number;
};

export const sequences = {
  all: () => (edb().prepare("SELECT * FROM EmailSequence ORDER BY createdAt DESC").all() as SequenceRow[]).map(toSequence),
  get: (id: string) => { const r = edb().prepare("SELECT * FROM EmailSequence WHERE id = ?").get(id) as SequenceRow | undefined; return r ? toSequence(r) : null; },
  save(v: Partial<Sequence> & { name: string; trigger: Trigger; steps: Step[] }): Sequence {
    const id = v.id ?? createId();
    const cur = v.id ? this.get(v.id) : null;
    if (cur) {
      // Switching on (or changing what starts it) only picks up events from now: no burst of old leads
      const fresh = (!cur.active && v.active) || JSON.stringify(cur.trigger) !== JSON.stringify(v.trigger);
      edb().prepare("UPDATE EmailSequence SET name = ?, mailboxId = ?, trigger = ?, steps = ?, stopOnReply = ?, active = ?, watermark = ?, updatedAt = ? WHERE id = ?")
        .run(v.name, v.mailboxId ?? null, JSON.stringify(v.trigger), JSON.stringify(v.steps), v.stopOnReply === false ? 0 : 1, v.active ? 1 : 0, fresh ? now() : cur.watermark, now(), id);
    } else {
      edb().prepare("INSERT INTO EmailSequence (id, name, mailboxId, trigger, steps, stopOnReply, active, watermark, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .run(id, v.name, v.mailboxId ?? null, JSON.stringify(v.trigger), JSON.stringify(v.steps), v.stopOnReply === false ? 0 : 1, v.active ? 1 : 0, now(), now(), now());
    }
    if (v.handoff !== undefined) {
      edb().prepare("UPDATE EmailSequence SET handoff = ? WHERE id = ?").run(v.handoff ? JSON.stringify(v.handoff) : null, id);
      if (startsFresh(cur?.handoff ?? null, v.handoff)) edb().prepare("UPDATE EmailEnrollment SET handedAt = ? WHERE sequenceId = ? AND handedAt IS NULL AND status <> 'active'").run(now(), id);
    }
    return this.get(id)!;
  },
  setWatermark: (id: string, at: string) => edb().prepare("UPDATE EmailSequence SET watermark = ? WHERE id = ?").run(at, id),
  remove(id: string) { const d = edb(); d.transaction(() => { d.prepare("DELETE FROM EmailEnrollment WHERE sequenceId = ?").run(id); d.prepare("DELETE FROM EmailSequence WHERE id = ?").run(id); })(); },
  stats: (id: string) => edb().prepare("SELECT SUM(status = 'active') AS active, SUM(status = 'done') AS done, SUM(status = 'stopped') AS stopped FROM EmailEnrollment WHERE sequenceId = ?").get(id) as { active: number | null; done: number | null; stopped: number | null },
  mailStats: (id: string): Stats => zeroStats(edb().prepare(`SELECT ${STATS_SQL} FROM EmailRecipient WHERE enrollmentId IN (SELECT id FROM EmailEnrollment WHERE sequenceId = ?)`).get(id) as Partial<Stats>),
};

export const enrollments = {
  of: (sequenceId: string, limit = 200) => edb().prepare("SELECT * FROM EmailEnrollment WHERE sequenceId = ? ORDER BY createdAt DESC LIMIT ?").all(sequenceId, limit) as Enrollment[],
  get: (id: string) => (edb().prepare("SELECT * FROM EmailEnrollment WHERE id = ?").get(id) as Enrollment | undefined) ?? null,
  /** Starts someone on a sequence, unless they're already on it */
  enroll(s: Sequence, p: { email: string; name?: string | null; contactId?: string | null; leadId?: string | null; invoiceId?: string | null; untilPaid?: boolean }): Enrollment | null {
    const e = cleanAddr(p.email);
    if (!isEmail(e) || !s.steps.length) return null;
    const d = edb();
    if (d.prepare("SELECT 1 FROM EmailEnrollment WHERE sequenceId = ? AND email = ? AND (status = 'active' OR (invoiceId IS ? AND leadId IS ?))").get(s.id, e, p.invoiceId ?? null, p.leadId ?? null)) return null;
    const id = createId();
    const first = s.steps[0];
    const at = new Date(Date.now() + first.wait * (first.unit === "days" ? 86_400_000 : 3_600_000)).toISOString();
    d.prepare("INSERT INTO EmailEnrollment (id, sequenceId, email, name, contactId, leadId, invoiceId, step, nextAt, status, createdAt, updatedAt, untilPaid) VALUES (?,?,?,?,?,?,?, 0, ?, 'active', ?, ?, ?)")
      .run(id, s.id, e, p.name ?? null, p.contactId ?? null, p.leadId ?? null, p.invoiceId ?? null, at, now(), now(), p.untilPaid ? 1 : 0);
    return this.get(id);
  },
  due: (limit = 50) => edb().prepare("SELECT * FROM EmailEnrollment WHERE status = 'active' AND nextAt <= ? ORDER BY nextAt LIMIT ?").all(now(), limit) as Enrollment[],
  advance: (id: string, step: number, nextAt: string | null) =>
    edb().prepare("UPDATE EmailEnrollment SET step = ?, nextAt = ?, status = CASE WHEN ? IS NULL THEN 'done' ELSE status END, updatedAt = ? WHERE id = ?").run(step, nextAt, nextAt, now(), id),
  stop: (id: string, reason: string) => edb().prepare("UPDATE EmailEnrollment SET status = 'stopped', reason = ?, nextAt = NULL, updatedAt = ? WHERE id = ? AND status = 'active'").run(reason, now(), id),
  /** They wrote back (or unsubscribed): stop every sequence that stops on reply */
  stopFor(email: string, reason: string) {
    return edb().prepare(`UPDATE EmailEnrollment SET status = 'stopped', reason = ?, nextAt = NULL, updatedAt = ? WHERE status = 'active' AND email = ?
      AND sequenceId IN (SELECT id FROM EmailSequence WHERE ${reason === "replied" ? "stopOnReply = 1" : "1 = 1"})`).run(reason, now(), cleanAddr(email)).changes;
  },
};

// ── settings ─────────────────────────────────────────────────────────────────

export type EmailSettings = { footer: string; address: string; trackOpens: boolean; trackClicks: boolean; newLeads: boolean;
  /** Most campaign emails one person gets in 7 days; 0 = no limit */
  maxPerWeek: number };
const DEFAULTS: EmailSettings = { footer: "", address: "", trackOpens: true, trackClicks: true, newLeads: false, maxPerWeek: 0 };
export function emailSettings(): EmailSettings {
  try { return { ...DEFAULTS, ...JSON.parse(db.settings.get("email.settings") || "{}") }; } catch { return DEFAULTS; }
}
export const saveEmailSettings = (s: EmailSettings) => db.settings.set("email.settings", JSON.stringify(s));
