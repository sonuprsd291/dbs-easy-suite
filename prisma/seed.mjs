import Database from "better-sqlite3";
import { createId } from "@paralleldrive/cuid2";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "dev.db");

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Create tables if they don't exist
db.exec(`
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
    utmSource TEXT,
    utmMedium TEXT,
    utmCampaign TEXT,
    utmContent TEXT,
    utmTerm TEXT,
    fbclid TEXT,
    gclid TEXT,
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
    leadId TEXT REFERENCES Lead(id),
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
`);

// Migrate existing DBs — add columns if missing
const existingLeadCols = db.prepare("PRAGMA table_info(Lead)").all().map((c) => c.name);
const newLeadCols = ["notes", "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "fbclid", "gclid"];
for (const col of newLeadCols) {
  if (!existingLeadCols.includes(col)) {
    db.prepare(`ALTER TABLE Lead ADD COLUMN ${col} TEXT`).run();
  }
}
// Add mediaUrl to Message if missing
const existingMsgCols = db.prepare("PRAGMA table_info(Message)").all().map((c) => c.name);
if (!existingMsgCols.includes("mediaUrl")) {
  db.prepare("ALTER TABLE Message ADD COLUMN mediaUrl TEXT").run();
}

// Seed stages
const stages = [
  { id: "new", name: "New", color: "#6366f1", position: 0 },
  { id: "contacted", name: "Contacted", color: "#f59e0b", position: 1 },
  { id: "qualified", name: "Qualified", color: "#3b82f6", position: 2 },
  { id: "proposal", name: "Proposal", color: "#8b5cf6", position: 3 },
  { id: "won", name: "Won", color: "#10b981", position: 4 },
  { id: "lost", name: "Lost", color: "#ef4444", position: 5 },
];

const insertStage = db.prepare(
  `INSERT OR IGNORE INTO Stage (id, name, color, position) VALUES (?, ?, ?, ?)`
);
for (const s of stages) insertStage.run(s.id, s.name, s.color, s.position);

// Seed leads
const leads = [
  { name: "Ravi Sharma", company: "Sharma Traders", value: 45000, phone: "+919876543210", email: "ravi@sharmatraders.com", source: "meta", stageId: "new" },
  { name: "Priya Mehta", company: "Mehta Jewels", value: 120000, phone: "+919812345678", email: "priya@mehtajewels.com", source: "google", stageId: "new" },
  { name: "Arjun Patel", company: "Patel Auto Parts", value: 85000, phone: "+919823456789", email: "arjun@patelauto.com", source: "whatsapp", stageId: "contacted" },
  { name: "Sunita Reddy", company: "Reddy Pharma", value: 250000, phone: "+919834567890", email: "sunita@reddypharma.com", source: "form", stageId: "qualified" },
  { name: "Kiran Kumar", company: "Kumar Textiles", value: 175000, phone: "+919845678901", email: "kiran@kumartextiles.com", source: "meta", stageId: "won" },
];

const insertLead = db.prepare(
  `INSERT OR IGNORE INTO Lead (id, name, company, value, phone, email, source, stageId, notes, utmSource, utmMedium, utmCampaign, utmContent, utmTerm, fbclid, gclid, createdAt, updatedAt)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, null, null, null, null, null, null, null, null, datetime('now'), datetime('now'))`
);
// Use deterministic IDs so re-running doesn't duplicate
const leadIds = ["lead1", "lead2", "lead3", "lead4", "lead5"];
leads.forEach((l, i) => insertLead.run(leadIds[i], l.name, l.company, l.value, l.phone, l.email, l.source, l.stageId));

console.log("✅ Database seeded successfully");
db.close();
