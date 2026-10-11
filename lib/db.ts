import Database from "better-sqlite3";
import path from "path";
import { createId } from "@paralleldrive/cuid2";

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), "prisma", "dev.db");

let _db: Database.Database | null = null;

function getDb(): Database.Database {
  if (!_db || !_db.open) {
    _db = new Database(DB_PATH);
    _db.pragma("journal_mode = WAL");
    _db.pragma("foreign_keys = ON");
    // Ensure Settings table exists (safe to run every time)
    _db.exec(`
      CREATE TABLE IF NOT EXISTS Settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }
  return _db;
}

// --------------- Types ---------------

export interface Stage {
  id: string;
  name: string;
  color: string;
  position: number;
}

export interface Lead {
  id: string;
  name: string;
  company: string | null;
  value: number;
  phone: string | null;
  email: string | null;
  source: string;
  stageId: string;
  notes: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  fbclid: string | null;
  gclid: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  waId: string;
  leadId: string | null;
  name: string | null;
  phone: string;
  lastMsg: string | null;
  lastMsgAt: string | null;
  unread: number;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  waMessageId: string | null;
  direction: "inbound" | "outbound";
  type: string;
  body: string | null;
  mediaUrl: string | null;
  status: string;
  createdAt: string;
}

// --------------- Stage ---------------

export const stage = {
  findMany({ orderBy }: { orderBy?: { position?: "asc" | "desc" } } = {}) {
    const db = getDb();
    const dir = orderBy?.position === "desc" ? "DESC" : "ASC";
    return db.prepare(`SELECT * FROM Stage ORDER BY position ${dir}`).all() as Stage[];
  },

  findManyWithLeads() {
    const db = getDb();
    const stages = db.prepare("SELECT * FROM Stage ORDER BY position ASC").all() as Stage[];
    const leads = db.prepare("SELECT * FROM Lead ORDER BY createdAt DESC").all() as Lead[];
    return stages.map((s) => ({
      ...s,
      leads: leads.filter((l) => l.stageId === s.id),
    }));
  },
};

// --------------- Lead ---------------

export const lead = {
  create(data: {
    name: string;
    company?: string | null;
    value?: number;
    phone?: string | null;
    email?: string | null;
    source?: string;
    stageId?: string;
    notes?: string | null;
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
    utmContent?: string | null;
    utmTerm?: string | null;
    fbclid?: string | null;
    gclid?: string | null;
  }): Lead {
    const db = getDb();
    const id = createId();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO Lead (id, name, company, value, phone, email, source, stageId, notes, utmSource, utmMedium, utmCampaign, utmContent, utmTerm, fbclid, gclid, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      data.name,
      data.company ?? null,
      data.value ?? 0,
      data.phone ?? null,
      data.email ?? null,
      data.source ?? "manual",
      data.stageId ?? "new",
      data.notes ?? null,
      data.utmSource ?? null,
      data.utmMedium ?? null,
      data.utmCampaign ?? null,
      data.utmContent ?? null,
      data.utmTerm ?? null,
      data.fbclid ?? null,
      data.gclid ?? null,
      now,
      now
    );
    return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as Lead;
  },

  update(
    id: string,
    data: Partial<Pick<Lead, "name" | "company" | "value" | "phone" | "email" | "stageId">>
  ): Lead {
    const db = getDb();
    const now = new Date().toISOString();
    const fields = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => `${k} = ?`);
    if (fields.length === 0) {
      return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as Lead;
    }
    const values = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([, v]) => v);
    db.prepare(
      `UPDATE Lead SET ${fields.join(", ")}, updatedAt = ? WHERE id = ?`
    ).run(...values, now, id);
    return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as Lead;
  },

  delete(id: string) {
    const db = getDb();
    db.prepare("DELETE FROM Lead WHERE id = ?").run(id);
  },
};

// --------------- Conversation ---------------

export const conversation = {
  findMany(): (Conversation & { lead: Lead | null })[] {
    const db = getDb();
    const convs = db
      .prepare("SELECT * FROM Conversation ORDER BY lastMsgAt DESC, createdAt DESC")
      .all() as Conversation[];
    return convs.map((c) => ({
      ...c,
      lead: c.leadId
        ? (db.prepare("SELECT * FROM Lead WHERE id = ?").get(c.leadId) as Lead)
        : null,
    }));
  },

  findById(id: string): (Conversation & { lead: Lead | null; messages: Message[] }) | null {
    const db = getDb();
    const conv = db.prepare("SELECT * FROM Conversation WHERE id = ?").get(id) as Conversation | undefined;
    if (!conv) return null;
    const messages = db
      .prepare("SELECT * FROM Message WHERE conversationId = ? ORDER BY createdAt ASC")
      .all(id) as Message[];
    const leadRow = conv.leadId
      ? (db.prepare("SELECT * FROM Lead WHERE id = ?").get(conv.leadId) as Lead)
      : null;
    return { ...conv, lead: leadRow, messages };
  },

  findByWaId(waId: string): Conversation | null {
    const db = getDb();
    return (db.prepare("SELECT * FROM Conversation WHERE waId = ?").get(waId) as Conversation) ?? null;
  },

  upsertByWaId(data: {
    waId: string;
    phone: string;
    name?: string | null;
  }): Conversation {
    const db = getDb();
    const existing = conversation.findByWaId(data.waId);
    if (existing) {
      if (data.name && data.name !== existing.name) {
        const now = new Date().toISOString();
        db.prepare("UPDATE Conversation SET name = ?, updatedAt = ? WHERE waId = ?").run(
          data.name,
          now,
          data.waId
        );
      }
      return db.prepare("SELECT * FROM Conversation WHERE waId = ?").get(data.waId) as Conversation;
    }
    const id = createId();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO Conversation (id, waId, phone, name, unread, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).run(id, data.waId, data.phone, data.name ?? null, now, now);
    return db.prepare("SELECT * FROM Conversation WHERE id = ?").get(id) as Conversation;
  },

  markRead(id: string) {
    const db = getDb();
    db.prepare("UPDATE Conversation SET unread = 0, updatedAt = ? WHERE id = ?").run(
      new Date().toISOString(),
      id
    );
  },

  linkLead(conversationId: string, leadId: string) {
    const db = getDb();
    db.prepare("UPDATE Conversation SET leadId = ?, updatedAt = ? WHERE id = ?").run(
      leadId,
      new Date().toISOString(),
      conversationId
    );
  },
};

// --------------- Message ---------------

export const message = {
  create(data: {
    conversationId: string;
    waMessageId?: string | null;
    direction: "inbound" | "outbound";
    type?: string;
    body?: string | null;
    mediaUrl?: string | null;
    status?: string;
  }): Message {
    const db = getDb();
    const id = createId();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO Message (id, conversationId, waMessageId, direction, type, body, mediaUrl, status, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      data.conversationId,
      data.waMessageId ?? null,
      data.direction,
      data.type ?? "text",
      data.body ?? null,
      data.mediaUrl ?? null,
      data.status ?? (data.direction === "outbound" ? "sent" : "delivered"),
      now
    );
    // Update conversation snippet + unread count
    const incUnread = data.direction === "inbound" ? 1 : 0;
    db.prepare(
      `UPDATE Conversation SET lastMsg = ?, lastMsgAt = ?, unread = unread + ?, updatedAt = ? WHERE id = ?`
    ).run(data.body ?? "(media)", now, incUnread, now, data.conversationId);
    return db.prepare("SELECT * FROM Message WHERE id = ?").get(id) as Message;
  },

  findByConversation(conversationId: string): Message[] {
    const db = getDb();
    return db
      .prepare("SELECT * FROM Message WHERE conversationId = ? ORDER BY createdAt ASC")
      .all(conversationId) as Message[];
  },

  existsByWaId(waMessageId: string): boolean {
    const db = getDb();
    return !!db.prepare("SELECT 1 FROM Message WHERE waMessageId = ?").get(waMessageId);
  },
};

// --------------- PushSubscription ---------------

export interface PushSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  createdAt: string;
}

export const pushSubscription = {
  upsert(data: { endpoint: string; p256dh: string; auth: string }): PushSubscription {
    const db = getDb();
    db.prepare(`
      INSERT INTO PushSubscription (id, endpoint, p256dh, auth, createdAt)
      VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
    `).run(createId(), data.endpoint, data.p256dh, data.auth);
    return db.prepare("SELECT * FROM PushSubscription WHERE endpoint = ?").get(data.endpoint) as PushSubscription;
  },

  findAll(): PushSubscription[] {
    const db = getDb();
    return db.prepare("SELECT * FROM PushSubscription").all() as PushSubscription[];
  },

  delete(endpoint: string) {
    const db = getDb();
    db.prepare("DELETE FROM PushSubscription WHERE endpoint = ?").run(endpoint);
  },
};

// --------------- Settings ---------------

export const settings = {
  get(key: string): string | null {
    const db = getDb();
    const row = db.prepare("SELECT value FROM Settings WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value ?? null;
  },

  getMany(keys: string[]): Record<string, string> {
    const db = getDb();
    const result: Record<string, string> = {};
    for (const key of keys) {
      const row = db.prepare("SELECT value FROM Settings WHERE key = ?").get(key) as { value: string } | undefined;
      if (row) result[key] = row.value;
    }
    return result;
  },

  getAll(): Record<string, string> {
    const db = getDb();
    const rows = db.prepare("SELECT key, value FROM Settings").all() as { key: string; value: string }[];
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  },

  set(key: string, value: string) {
    const db = getDb();
    db.prepare(`
      INSERT INTO Settings (key, value, updatedAt)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
    `).run(key, value);
  },

  setMany(data: Record<string, string>) {
    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO Settings (key, value, updatedAt)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
    `);
    const tx = db.transaction((entries: [string, string][]) => {
      for (const [key, value] of entries) stmt.run(key, value);
    });
    tx(Object.entries(data));
  },

  delete(key: string) {
    const db = getDb();
    db.prepare("DELETE FROM Settings WHERE key = ?").run(key);
  },
};

export const db = { stage, lead, conversation, message, pushSubscription, settings };
export default db;
