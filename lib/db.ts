import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
import { createId } from "@paralleldrive/cuid2";

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), "prisma", "dev.db");

let _db: Database.Database | null = null;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS Stage (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#6366f1',
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS Lead (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    company TEXT,
    value REAL NOT NULL DEFAULT 0,
    phone TEXT,
    email TEXT,
    source TEXT,
    stageId TEXT NOT NULL REFERENCES Stage(id),
    notes TEXT,
    utmSource TEXT, utmMedium TEXT, utmCampaign TEXT, utmContent TEXT, utmTerm TEXT,
    fbclid TEXT, gclid TEXT,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS Conversation (
    id TEXT PRIMARY KEY,
    waId TEXT UNIQUE NOT NULL,
    phone TEXT NOT NULL,
    name TEXT,
    lastMsg TEXT,
    lastMsgAt TEXT,
    unread INTEGER NOT NULL DEFAULT 0,
    leadId TEXT REFERENCES Lead(id) ON DELETE SET NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS Message (
    id TEXT PRIMARY KEY,
    conversationId TEXT NOT NULL REFERENCES Conversation(id),
    waMessageId TEXT UNIQUE,
    direction TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    body TEXT,
    mediaUrl TEXT,
    status TEXT NOT NULL DEFAULT 'sent',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS PushSubscription (
    id TEXT PRIMARY KEY,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS Settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS ConversionEvent (
    id TEXT PRIMARY KEY,
    leadId TEXT NOT NULL,
    event TEXT NOT NULL,      -- lead | qualified | converted
    platform TEXT NOT NULL,   -- meta | google
    status TEXT NOT NULL,     -- sent | failed | skipped
    detail TEXT,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (leadId, event, platform)
  );
  CREATE TABLE IF NOT EXISTS User (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    passwordHash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
    active INTEGER NOT NULL DEFAULT 1,
    sessionVersion INTEGER NOT NULL DEFAULT 1,
    lastLoginAt TEXT,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

/** Attribution + customer-match columns added to Lead (all nullable TEXT). */
export const LEAD_TRACKING_COLUMNS = [
  // campaign structure
  "utmId", "adGroup", "adGroupId", "ad", "adId", "placement", "network", "device", "matchType",
  // click / browser IDs
  "gbraid", "wbraid", "fbc", "fbp", "ttclid", "msclkid",
  // context
  "landingPage", "referrer", "userAgent", "clientIp", "pixelEventId", "formName", "firstTouch",
  // customer data for ad matching
  "firstName", "lastName", "city", "state", "zip", "country",
  // any other submitted fields, as JSON
  "extra",
] as const;

export type LeadTrackingColumn = (typeof LEAD_TRACKING_COLUMNS)[number];

const DEFAULT_STAGES = [
  ["new", "New", "#6366f1", 0],
  ["contacted", "Contacted", "#f59e0b", 1],
  ["qualified", "Qualified", "#3b82f6", 2],
  ["proposal", "Proposal", "#8b5cf6", 3],
  ["won", "Won", "#10b981", 4],
  ["lost", "Lost", "#ef4444", 5],
] as const;

function migrate(d: Database.Database) {
  d.exec(SCHEMA);
  // Columns added after the first release
  const cols = (t: string) =>
    (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  const leadCols = cols("Lead");
  for (const c of ["notes", "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "fbclid", "gclid", ...LEAD_TRACKING_COLUMNS]) {
    if (!leadCols.includes(c)) d.exec(`ALTER TABLE Lead ADD COLUMN ${c} TEXT`);
  }
  if (!cols("Message").includes("mediaUrl")) d.exec("ALTER TABLE Message ADD COLUMN mediaUrl TEXT");
  // Pipeline needs its stages
  const ins = d.prepare("INSERT OR IGNORE INTO Stage (id, name, color, position) VALUES (?, ?, ?, ?)");
  for (const s of DEFAULT_STAGES) ins.run(...s);
}

function getDb(): Database.Database {
  if (!_db || !_db.open) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    _db = new Database(DB_PATH);
    _db.pragma("journal_mode = WAL");
    _db.pragma("foreign_keys = ON");
    migrate(_db);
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

export type FullLead = Lead & Partial<Record<LeadTrackingColumn, string | null>>;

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
  findById(id: string): FullLead | null {
    return (getDb().prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead) ?? null;
  },

  create(
    data: { name: string; value?: number; source?: string; stageId?: string } & Partial<
      Record<
        | "company" | "phone" | "email" | "notes"
        | "utmSource" | "utmMedium" | "utmCampaign" | "utmContent" | "utmTerm" | "fbclid" | "gclid"
        | LeadTrackingColumn,
        string | null
      >
    >
  ): FullLead {
    const db = getDb();
    const id = createId();
    const now = new Date().toISOString();
    const row: Record<string, unknown> = {
      id,
      name: data.name,
      value: data.value ?? 0,
      source: data.source ?? "manual",
      stageId: data.stageId ?? "new",
      createdAt: now,
      updatedAt: now,
    };
    const textCols = ["company", "phone", "email", "notes", "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "fbclid", "gclid", ...LEAD_TRACKING_COLUMNS];
    for (const c of textCols) {
      const v = (data as Record<string, unknown>)[c];
      if (v !== undefined && v !== null && v !== "") row[c] = String(v);
    }
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO Lead (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => row[c]));
    return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
  },

  update(
    id: string,
    data: Partial<Pick<Lead, "name" | "company" | "value" | "phone" | "email" | "stageId">>
  ): FullLead {
    const db = getDb();
    const now = new Date().toISOString();
    const fields = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => `${k} = ?`);
    if (fields.length === 0) {
      return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
    }
    const values = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([, v]) => v);
    db.prepare(
      `UPDATE Lead SET ${fields.join(", ")}, updatedAt = ? WHERE id = ?`
    ).run(...values, now, id);
    return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
  },

  delete(id: string) {
    const db = getDb();
    // Unlink WhatsApp conversations first, otherwise the FK blocks the delete
    db.transaction(() => {
      db.prepare("UPDATE Conversation SET leadId = NULL WHERE leadId = ?").run(id);
      db.prepare("DELETE FROM Lead WHERE id = ?").run(id);
    })();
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

  updateStatusByWaId(waMessageId: string, status: string) {
    getDb().prepare("UPDATE Message SET status = ? WHERE waMessageId = ?").run(status, waMessageId);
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

// --------------- ConversionEvent ---------------

export type ConversionEventName = "lead" | "qualified" | "converted";
export type ConversionPlatform = "meta" | "google";
export type ConversionStatus = "sent" | "failed" | "skipped";

export interface ConversionEvent {
  id: string;
  leadId: string;
  event: ConversionEventName;
  platform: ConversionPlatform;
  status: ConversionStatus;
  detail: string | null;
  createdAt: string;
}

export const conversionEvent = {
  wasSent(leadId: string, event: ConversionEventName, platform: ConversionPlatform): boolean {
    return !!getDb()
      .prepare("SELECT 1 FROM ConversionEvent WHERE leadId = ? AND event = ? AND platform = ? AND status = 'sent'")
      .get(leadId, event, platform);
  },

  record(leadId: string, event: ConversionEventName, platform: ConversionPlatform, status: ConversionStatus, detail: string) {
    getDb()
      .prepare(
        `INSERT INTO ConversionEvent (id, leadId, event, platform, status, detail, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(leadId, event, platform) DO UPDATE SET
           status = excluded.status, detail = excluded.detail, createdAt = excluded.createdAt`
      )
      .run(createId(), leadId, event, platform, status, detail.slice(0, 500), new Date().toISOString());
  },

  recent(limit = 50): (ConversionEvent & { leadName: string | null })[] {
    return getDb()
      .prepare(
        `SELECT c.*, l.name AS leadName FROM ConversionEvent c
         LEFT JOIN Lead l ON l.id = c.leadId
         ORDER BY c.createdAt DESC LIMIT ?`
      )
      .all(limit) as (ConversionEvent & { leadName: string | null })[];
  },
};

// --------------- User ---------------

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: "admin" | "user";
  active: number;
  sessionVersion: number;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PublicUser = Omit<User, "passwordHash" | "sessionVersion" | "active"> & { active: boolean };

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    active: !!u.active,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

export const user = {
  count(): number {
    return (getDb().prepare("SELECT COUNT(*) AS n FROM User").get() as { n: number }).n;
  },

  countActiveAdmins(): number {
    return (getDb().prepare("SELECT COUNT(*) AS n FROM User WHERE role = 'admin' AND active = 1").get() as { n: number }).n;
  },

  findById(id: string): User | null {
    return (getDb().prepare("SELECT * FROM User WHERE id = ?").get(id) as User) ?? null;
  },

  findByEmail(email: string): User | null {
    return (getDb().prepare("SELECT * FROM User WHERE email = ?").get(email.trim().toLowerCase()) as User) ?? null;
  },

  findAll(): User[] {
    return getDb().prepare("SELECT * FROM User ORDER BY role ASC, name ASC").all() as User[];
  },

  create(data: { name: string; email: string; passwordHash: string; role: "admin" | "user" }): User {
    const d = getDb();
    const id = createId();
    const now = new Date().toISOString();
    d.prepare(
      `INSERT INTO User (id, name, email, passwordHash, role, active, sessionVersion, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`
    ).run(id, data.name.trim(), data.email.trim().toLowerCase(), data.passwordHash, data.role, now, now);
    return user.findById(id)!;
  },

  update(
    id: string,
    data: Partial<{ name: string; email: string; role: "admin" | "user"; active: boolean; passwordHash: string; bumpSession: boolean }>
  ): User | null {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (data.name !== undefined) { sets.push("name = ?"); vals.push(data.name.trim()); }
    if (data.email !== undefined) { sets.push("email = ?"); vals.push(data.email.trim().toLowerCase()); }
    if (data.role !== undefined) { sets.push("role = ?"); vals.push(data.role); }
    if (data.active !== undefined) { sets.push("active = ?"); vals.push(data.active ? 1 : 0); }
    if (data.passwordHash !== undefined) { sets.push("passwordHash = ?"); vals.push(data.passwordHash); }
    if (data.bumpSession) sets.push("sessionVersion = sessionVersion + 1");
    if (sets.length) {
      sets.push("updatedAt = ?");
      vals.push(new Date().toISOString(), id);
      getDb().prepare(`UPDATE User SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
    }
    return user.findById(id);
  },

  touchLogin(id: string) {
    getDb().prepare("UPDATE User SET lastLoginAt = ? WHERE id = ?").run(new Date().toISOString(), id);
  },

  delete(id: string) {
    getDb().prepare("DELETE FROM User WHERE id = ?").run(id);
  },
};

export const db = { stage, lead, conversation, message, pushSubscription, settings, user, conversionEvent };
export default db;
