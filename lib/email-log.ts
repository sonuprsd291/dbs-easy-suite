import { getDb } from "@/lib/db";

export type EmailStatus = "accepted" | "partial" | "failed";
export type EmailLogEntry = {
  id: number;
  createdAt: string;
  status: EmailStatus;
  subject: string;
  to: string;
  cc: string;
  bcc: string;
  accepted: string;
  rejected: string;
  attachments: string;
  preview: string;
  error: string;
};

const MAX_ENTRIES = 2000;
const PAGE_SIZE = 25;
const cutoff = () => new Date(Date.now() - 30 * 86_400_000).toISOString();
let ready = false;

function database() {
  const db = getDb();
  if (!ready) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS EmailLog (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        createdAt TEXT NOT NULL,
        status TEXT NOT NULL,
        subject TEXT NOT NULL,
        "to" TEXT NOT NULL,
        cc TEXT NOT NULL,
        bcc TEXT NOT NULL,
        accepted TEXT NOT NULL,
        rejected TEXT NOT NULL,
        attachments TEXT NOT NULL,
        preview TEXT NOT NULL,
        error TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS EmailLog_createdAt ON EmailLog(createdAt);
    `);
    ready = true;
  }
  return db;
}

function prune() {
  const db = database();
  db.prepare("DELETE FROM EmailLog WHERE createdAt < ?").run(cutoff());
  db.prepare(`
    DELETE FROM EmailLog WHERE id <= coalesce(
      (SELECT id FROM EmailLog ORDER BY id DESC LIMIT 1 OFFSET ?), 0
    )
  `).run(MAX_ENTRIES);
}

export function recordEmail(entry: Omit<EmailLogEntry, "id" | "createdAt">) {
  try {
    const db = database();
    db.prepare(`
      INSERT INTO EmailLog (createdAt, status, subject, "to", cc, bcc, accepted, rejected, attachments, preview, error)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(new Date().toISOString(), entry.status, entry.subject.slice(0, 300), entry.to.slice(0, 3000),
      entry.cc.slice(0, 3000), entry.bcc.slice(0, 3000), entry.accepted.slice(0, 3000), entry.rejected.slice(0, 3000),
      entry.attachments.slice(0, 1000), entry.preview.slice(0, 600), entry.error.slice(0, 300));
    prune();
  } catch {
    // A log failure must not change the outcome of an SMTP send.
    console.warn("[email-log] Could not record the SMTP attempt");
  }
}

export function listEmailLog(query: string, status: EmailStatus | "", before: number | null) {
  prune();
  const entries = database().prepare(`
    SELECT * FROM EmailLog
    WHERE (? IS NULL OR id < ?) AND (? = '' OR status = ?)
      AND instr(lower(subject || ' ' || "to" || ' ' || cc || ' ' || bcc), lower(?)) > 0
    ORDER BY id DESC LIMIT ?
  `).all(before, before, status, status, query, PAGE_SIZE + 1) as EmailLogEntry[];
  const page = entries.slice(0, PAGE_SIZE);
  return { entries: page, nextBefore: entries.length > PAGE_SIZE ? page[page.length - 1].id : null };
}
