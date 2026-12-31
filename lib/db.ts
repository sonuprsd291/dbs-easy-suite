import Database from "better-sqlite3";
import { COMPANY_KEYS, PERSON_KEYS } from "./contact-fields";
import { BILLING_KEYS, type Billing } from "@/lib/billing";
import path from "path";
import fs from "fs";
import { createId } from "@paralleldrive/cuid2";
import { cleanTags } from "./tags";
import { allEmails, allPhones, cleanExtras, emailKey as leadEmailKey, parseEntries, phoneKey as leadPhoneKey } from "./lead-contacts";

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), "prisma", "dev.db");
/** Uploaded lead files live beside the database (in Docker: the /data volume). */
export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(path.dirname(DB_PATH), "uploads");

/** An upload id that is safe to use as a file name: one path segment, cuid2-style. Anything else maps to a name that can't exist. */
export function safeFileId(id: string): string {
  return typeof id === "string" && /^[a-z0-9_-]{8,64}$/i.test(id) ? id : "_invalid_";
}

/** Lead columns that lead.update may set (the SET clause is built from object keys). */
const LEAD_UPDATE_COLUMNS = new Set([
  "name", "company", "value", "phone", "email", "extraPhones", "extraEmails", "phoneLabel", "emailLabel", "stageId", "assignedTo",
  "nextFollowUpAt", "lostReason", "firstResponseAt", "tags", "branchId", "coOwners", "followUpRemindedAt", "address", "city", "state", "zip", "country",
]);

let _db: Database.Database | null = null;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS Stage (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#6366f1',
    position INTEGER NOT NULL DEFAULT 0,
    type TEXT NOT NULL DEFAULT 'open'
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
  CREATE TABLE IF NOT EXISTS CustomField (
    id TEXT PRIMARY KEY,
    key TEXT UNIQUE NOT NULL,
    label TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',  -- text | long_text | number | url | select | date
    options TEXT,                       -- JSON array, for select
    position INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS ConversionEvent (
    id TEXT PRIMARY KEY,
    leadId TEXT NOT NULL,
    event TEXT NOT NULL,      -- lead | qualified | converted
    platform TEXT NOT NULL,   -- meta | google | ga4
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
  CREATE TABLE IF NOT EXISTS LeadNote (
    id TEXT PRIMARY KEY,
    leadId TEXT NOT NULL REFERENCES Lead(id) ON DELETE CASCADE,
    userId TEXT,
    kind TEXT NOT NULL DEFAULT 'comment',
    body TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_note_lead ON LeadNote(leadId, createdAt);
  CREATE TABLE IF NOT EXISTS LeadAttachment (
    id TEXT PRIMARY KEY,
    leadId TEXT NOT NULL REFERENCES Lead(id) ON DELETE CASCADE,
    userId TEXT,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_att_lead ON LeadAttachment(leadId);
  CREATE TABLE IF NOT EXISTS Task (
    id TEXT PRIMARY KEY,
    leadId TEXT REFERENCES Lead(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    dueAt TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    assigneeId TEXT,
    createdBy TEXT,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    completedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_task_lead ON Task(leadId);
  CREATE TABLE IF NOT EXISTS MetaLead (
    leadgenId TEXT PRIMARY KEY,
    leadId TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS Automation (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    trigger TEXT NOT NULL,
    config TEXT NOT NULL DEFAULT '{}',
    actions TEXT NOT NULL DEFAULT '[]',
    since TEXT NOT NULL,
    runCount INTEGER NOT NULL DEFAULT 0,
    lastRunAt TEXT,
    createdBy TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS AutomationLog (
    id TEXT PRIMARY KEY,
    automationId TEXT NOT NULL REFERENCES Automation(id) ON DELETE CASCADE,
    eventKey TEXT NOT NULL,
    leadId TEXT,
    status TEXT NOT NULL,
    message TEXT,
    createdAt TEXT NOT NULL,
    UNIQUE(automationId, eventKey)
  );
  CREATE INDEX IF NOT EXISTS idx_autolog_time ON AutomationLog(createdAt);
  CREATE TABLE IF NOT EXISTS Notification (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    url TEXT,
    createdAt TEXT NOT NULL,
    readAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_notif_user ON Notification(userId, createdAt);
  CREATE TABLE IF NOT EXISTS AuditLog (
    id TEXT PRIMARY KEY,
    userId TEXT,
    action TEXT NOT NULL,
    detail TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_time ON AuditLog(createdAt);
  CREATE TABLE IF NOT EXISTS InboundReceipt (
    hash TEXT PRIMARY KEY,                 -- fingerprint of a website submission, no personal details
    leadId TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_inbound_receipt_time ON InboundReceipt(createdAt);
  CREATE TABLE IF NOT EXISTS Template (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'any',   -- any | whatsapp | email
    subject TEXT,
    body TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );
`;

/** Attribution + customer-match columns added to Lead (all nullable TEXT). */
export const LEAD_TRACKING_COLUMNS = [
  // campaign structure
  "utmId", "adGroup", "adGroupId", "ad", "adId", "placement", "network", "device", "matchType",
  // click / browser IDs
  "gbraid", "wbraid", "fbc", "fbp", "ttclid", "msclkid", "gaClientId", "gaSessionId",
  // context
  "landingPage", "referrer", "userAgent", "clientIp", "pixelEventId", "formName", "firstTouch",
  // customer data for ad matching
  "firstName", "lastName", "address", "city", "state", "zip", "country",
  // any other submitted fields, as JSON
  "extra",
  // values for admin-defined custom fields, as JSON { key: value }
  "custom",
] as const;

export type LeadTrackingColumn = (typeof LEAD_TRACKING_COLUMNS)[number];

const DEFAULT_STAGES = [
  ["new", "New", "#6366f1", 0, "open"],
  ["contacted", "Contacted", "#f59e0b", 1, "open"],
  ["qualified", "Qualified", "#3b82f6", 2, "qualified"],
  ["proposal", "Proposal", "#8b5cf6", 3, "qualified"],
  ["won", "Won", "#10b981", 4, "won"],
  ["lost", "Lost", "#ef4444", 5, "lost"],
] as const;

const CONTACT_SCHEMA = `
CREATE TABLE IF NOT EXISTS Contact (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  phoneKey TEXT,
  email TEXT,
  emailKey TEXT,
  company TEXT,
  labels TEXT,
  notes TEXT,
  createdBy TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS Activity (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  kind TEXT NOT NULL,
  leadId TEXT,
  value REAL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user ON Activity(userId, createdAt);
CREATE INDEX IF NOT EXISTS idx_activity_time ON Activity(createdAt);
CREATE TABLE IF NOT EXISTS ManualLeadEvent (
  id INTEGER PRIMARY KEY,
  leadId TEXT NOT NULL,
  actorId TEXT NOT NULL,
  kind TEXT NOT NULL,
  assigneeId TEXT,
  value REAL,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_manual_lead_event_time ON ManualLeadEvent(createdAt);
CREATE INDEX IF NOT EXISTS idx_manual_lead_event_lead ON ManualLeadEvent(leadId);
CREATE INDEX IF NOT EXISTS idx_activity_lead_kind ON Activity(leadId, kind, createdAt);
CREATE TABLE IF NOT EXISTS Company (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nameKey TEXT NOT NULL,
  website TEXT,
  phone TEXT,
  email TEXT,
  notes TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_company_key ON Company(nameKey);
CREATE INDEX IF NOT EXISTS idx_contact_phone ON Contact(phoneKey);
CREATE INDEX IF NOT EXISTS idx_contact_email ON Contact(emailKey);
`;

function migrate(d: Database.Database) {
  d.exec(SCHEMA);
  d.exec(CONTACT_SCHEMA);
  // Instagram / Messenger alerts used to share the WhatsApp badge: they have their own kind now
  d.prepare("UPDATE Notification SET kind = 'social' WHERE kind = 'message' AND url LIKE '/crm/social%'").run();
  d.prepare("INSERT OR IGNORE INTO Settings (key, value) VALUES ('performance.startedAt', ?)").run(new Date().toISOString());
  if (!(d.prepare("PRAGMA table_info(Contact)").all() as { name: string }[]).some((c) => c.name === "companyId")) d.exec("ALTER TABLE Contact ADD COLUMN companyId TEXT");
  // Billing details, the same set on people and businesses, so either can be invoiced (Invoicing)
  for (const t of ["Contact", "Company"]) {
    const have = (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((x) => x.name);
    for (const c of BILLING_KEYS) if (!have.includes(c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} TEXT`);
  }
  // Core fields on people and businesses (job title, industry, owner…)
  for (const [t, keys] of [["Contact", PERSON_KEYS], ["Company", COMPANY_KEYS]] as const) {
    const have = (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((x) => x.name);
    for (const c of keys) if (!have.includes(c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} TEXT`);
  }
  // Labels on companies too (Customer, Vendor, …), same as on people
  if (!(d.prepare("PRAGMA table_info(Company)").all() as { name: string }[]).some((x) => x.name === "labels")) d.exec("ALTER TABLE Company ADD COLUMN labels TEXT");
  // Columns added after the first release
  const cols = (t: string) =>
    (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  const automationLogCols = cols("AutomationLog");
  for (const c of ["retryStatus", "retryMessage", "retriedAt"]) {
    if (!automationLogCols.includes(c)) d.exec(`ALTER TABLE AutomationLog ADD COLUMN ${c} TEXT`);
  }
  const leadCols = cols("Lead");
  for (const c of ["notes", "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "fbclid", "gclid", ...LEAD_TRACKING_COLUMNS]) {
    if (!leadCols.includes(c)) d.exec(`ALTER TABLE Lead ADD COLUMN ${c} TEXT`);
  }
  for (const c of ["extraPhones", "extraEmails", "phoneLabel", "emailLabel"]) if (!leadCols.includes(c)) d.exec(`ALTER TABLE Lead ADD COLUMN ${c} TEXT`);
  if (!leadCols.includes("assignedTo")) d.exec("ALTER TABLE Lead ADD COLUMN assignedTo TEXT");
  if (!cols("PushSubscription").includes("userId")) d.exec("ALTER TABLE PushSubscription ADD COLUMN userId TEXT");
  for (const c of ["nextFollowUpAt", "lostReason", "firstResponseAt", "followUpRemindedAt"]) {
    if (!leadCols.includes(c)) d.exec(`ALTER TABLE Lead ADD COLUMN ${c} TEXT`);
  }
  if (!cols("Notification").includes("groupKey")) {
    d.exec("ALTER TABLE Notification ADD COLUMN groupKey TEXT");
    d.exec("ALTER TABLE Notification ADD COLUMN count INTEGER NOT NULL DEFAULT 1");
  }
  if (!leadCols.includes("tags")) d.exec("ALTER TABLE Lead ADD COLUMN tags TEXT");
  if (!leadCols.includes("contactId")) d.exec("ALTER TABLE Lead ADD COLUMN contactId TEXT");
  d.exec("CREATE INDEX IF NOT EXISTS idx_lead_contact ON Lead(contactId)");
  if (!leadCols.includes("branchId")) d.exec("ALTER TABLE Lead ADD COLUMN branchId TEXT");
  // Extra owners besides assignedTo (JSON array of user ids), used when "More than one owner per lead" is on
  if (!leadCols.includes("coOwners")) d.exec("ALTER TABLE Lead ADD COLUMN coOwners TEXT");
  if (!leadCols.includes("isDemo")) d.exec("ALTER TABLE Lead ADD COLUMN isDemo INTEGER NOT NULL DEFAULT 0");
  const userCols = cols("User");
  // Which apps a user may open (JSON list of module ids); NULL = every app. Admins always see everything.
  if (!userCols.includes("apps")) d.exec("ALTER TABLE User ADD COLUMN apps TEXT");
  // Team profile + roles inside each app (JSON {crm, invoice}) + the one Owner account
  for (const [c, def] of [["phone", "TEXT"], ["title", "TEXT"], ["department", "TEXT"], ["managerId", "TEXT"], ["joinedOn", "TEXT"], ["appRoles", "TEXT"], ["isOwner", "INTEGER NOT NULL DEFAULT 0"]] as const) {
    if (!userCols.includes(c)) d.exec(`ALTER TABLE User ADD COLUMN ${c} ${def}`);
  }
  // Earliest active admin becomes the Owner if nobody is yet
  if (!(d.prepare("SELECT 1 FROM User WHERE isOwner = 1").get())) {
    const first = d.prepare("SELECT id FROM User WHERE role = 'admin' AND active = 1 ORDER BY createdAt LIMIT 1").get() as { id: string } | undefined;
    if (first) d.prepare("UPDATE User SET isOwner = 1 WHERE id = ?").run(first.id);
  }
  if (!userCols.includes("totpSecret")) d.exec("ALTER TABLE User ADD COLUMN totpSecret TEXT");
  if (!userCols.includes("totpEnabled")) d.exec("ALTER TABLE User ADD COLUMN totpEnabled INTEGER NOT NULL DEFAULT 0");
  d.exec("CREATE INDEX IF NOT EXISTS idx_lead_assigned ON Lead(assignedTo); CREATE INDEX IF NOT EXISTS idx_lead_stage ON Lead(stageId);");
  // Lookups that grow with the data: messages per chat, contacts per company, chats per lead, tasks per person
  d.exec(`CREATE INDEX IF NOT EXISTS idx_msg_conv ON Message(conversationId, createdAt);
    CREATE INDEX IF NOT EXISTS idx_contact_company ON Contact(companyId);
    CREATE INDEX IF NOT EXISTS idx_conv_lead ON Conversation(leadId);
    CREATE INDEX IF NOT EXISTS idx_conv_last ON Conversation(lastMsgAt);
    CREATE INDEX IF NOT EXISTS idx_task_assignee ON Task(assigneeId, done);`);
  if (!leadCols.includes("stageChangedAt")) d.exec("ALTER TABLE Lead ADD COLUMN stageChangedAt TEXT");
  if (!cols("Task").includes("remindedAt")) d.exec("ALTER TABLE Task ADD COLUMN remindedAt TEXT");
  if (!cols("Message").includes("mediaUrl")) d.exec("ALTER TABLE Message ADD COLUMN mediaUrl TEXT");
  // WhatsApp media (files are stored on disk, see lib/whatsapp.ts)
  const msgCols = cols("Message");
  if (!msgCols.includes("replyToWaId")) d.exec("ALTER TABLE Message ADD COLUMN replyToWaId TEXT");
  for (const [c, t] of [["mediaId", "TEXT"], ["mediaMime", "TEXT"], ["mediaName", "TEXT"], ["mediaSize", "INTEGER"], ["mediaState", "TEXT"]] as const) {
    if (!msgCols.includes(c)) d.exec(`ALTER TABLE Message ADD COLUMN ${c} ${t}`);
  }
  // WhatsApp team inbox: open/closed chats, opt-outs, who sent each message, reactions, private notes (direction = 'note')
  const convCols = cols("Conversation");
  for (const [c, t] of [["status", "TEXT NOT NULL DEFAULT 'open'"], ["closedAt", "TEXT"], ["optedOut", "INTEGER NOT NULL DEFAULT 0"], ["channel", "TEXT NOT NULL DEFAULT 'whatsapp'"], ["handle", "TEXT"]] as const) {
    if (!convCols.includes(c)) d.exec(`ALTER TABLE Conversation ADD COLUMN ${c} ${t}`);
  }
  const msgCols2 = cols("Message");
  for (const c of ["sentBy", "reaction", "theirReaction", "error", "transcript"]) if (!msgCols2.includes(c)) d.exec(`ALTER TABLE Message ADD COLUMN ${c} TEXT`);
  // Held-back messages and system notices saved before they were marked: they don't open the reply window
  d.exec("UPDATE Message SET sentBy = 'held' WHERE direction = 'inbound' AND sentBy IS NULL AND (body LIKE '⚠️ They sent %' OR body LIKE '⚠️ WhatsApp didn''t pass%' OR body LIKE 'They sent a kind of message%' OR body LIKE 'ℹ️ %')");
  d.exec(`CREATE INDEX IF NOT EXISTS idx_message_outbound_reply_date ON Message(createdAt, conversationId, sentBy)
    WHERE direction = 'outbound' AND sentBy IS NOT NULL AND status IN ('sent', 'delivered', 'read');`);
  d.exec(`CREATE TABLE IF NOT EXISTS Broadcast (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, template TEXT NOT NULL, audience TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sending', total INTEGER NOT NULL DEFAULT 0,
      createdBy TEXT, createdAt TEXT NOT NULL, finishedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS BroadcastRecipient (
      id TEXT PRIMARY KEY, broadcastId TEXT NOT NULL REFERENCES Broadcast(id) ON DELETE CASCADE,
      leadId TEXT, name TEXT, phone TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
      waMessageId TEXT, error TEXT, sentAt TEXT, repliedAt TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_bcr_b ON BroadcastRecipient(broadcastId, status);
    CREATE INDEX IF NOT EXISTS idx_bcr_wa ON BroadcastRecipient(waMessageId);
    CREATE INDEX IF NOT EXISTS idx_bcr_phone ON BroadcastRecipient(phone, sentAt);
    CREATE TABLE IF NOT EXISTS WaConsent (
      waId TEXT PRIMARY KEY, status TEXT NOT NULL, source TEXT NOT NULL, note TEXT, userId TEXT, at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS WaConsentLog (
      id TEXT PRIMARY KEY, waId TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL, note TEXT, userId TEXT, at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_waconsentlog ON WaConsentLog(waId, at);`);
  // The WhatsApp app: drafts and send times, what a person did with a broadcast. `app` = 'whatsapp' when made there, empty for the CRM's own
  const bcCols = cols("Broadcast"), bcrCols = cols("BroadcastRecipient");
  for (const c of ["app", "scheduledAt", "startedAt", "note", "updatedAt"]) if (!bcCols.includes(c)) d.exec(`ALTER TABLE Broadcast ADD COLUMN ${c} TEXT`);
  for (const c of ["contactId", "company", "readAt", "button", "optedOutAt"]) if (!bcrCols.includes(c)) d.exec(`ALTER TABLE BroadcastRecipient ADD COLUMN ${c} TEXT`);
  // Automated messages: a sequence keeps its sends in BroadcastRecipient too (its own Broadcast row has app = 'sequence'), and what Meta charged
  for (const [c, t] of [["enrollmentId", "TEXT"], ["stepId", "TEXT"], ["category", "TEXT"], ["cost", "REAL"], ["charged", "INTEGER"]] as const) if (!bcrCols.includes(c)) d.exec(`ALTER TABLE BroadcastRecipient ADD COLUMN ${c} ${t}`);
  d.exec(`CREATE TABLE IF NOT EXISTS WaSequence (
      id TEXT PRIMARY KEY REFERENCES Broadcast(id) ON DELETE CASCADE, trigger TEXT NOT NULL, steps TEXT NOT NULL, stopOnReply INTEGER NOT NULL DEFAULT 1,
      optedInOnly INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 0, watermark TEXT
    );
    CREATE TABLE IF NOT EXISTS WaEnrollment (
      id TEXT PRIMARY KEY, sequenceId TEXT NOT NULL REFERENCES WaSequence(id) ON DELETE CASCADE, phone TEXT NOT NULL, name TEXT, company TEXT,
      contactId TEXT, leadId TEXT, invoiceId TEXT, step INTEGER NOT NULL DEFAULT 0, stepId TEXT, nextAt TEXT, answering INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active', reason TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_waenrol_due ON WaEnrollment(status, nextAt);
    CREATE INDEX IF NOT EXISTS idx_waenrol_seq ON WaEnrollment(sequenceId, phone);
    CREATE INDEX IF NOT EXISTS idx_waenrol_phone ON WaEnrollment(phone, status);`);
  // Carrying on in the Email app when a series ends unanswered (lib/marketing/journeys.ts)
  if (!cols("WaSequence").includes("handoff")) d.exec("ALTER TABLE WaSequence ADD COLUMN handoff TEXT");
  for (const [c, t] of [["handedAt", "TEXT"], ["passed", "INTEGER"], ["untilPaid", "INTEGER NOT NULL DEFAULT 0"]]) if (!cols("WaEnrollment").includes(c)) d.exec(`ALTER TABLE WaEnrollment ADD COLUMN ${c} ${t}`);
  // Stage.type = what the stage means for ad conversions: open | qualified | won | lost
  if (!cols("Stage").includes("type")) {
    d.exec("ALTER TABLE Stage ADD COLUMN type TEXT NOT NULL DEFAULT 'open'");
    const setType = d.prepare("UPDATE Stage SET type = ? WHERE id = ?");
    for (const s of DEFAULT_STAGES) setType.run(s[4], s[0]);
  }
  // Seed the default pipeline only on a brand-new database (admins can then edit it freely)
  const seeded = d.prepare("SELECT value FROM Settings WHERE key = 'pipeline.seeded'").get();
  if (!seeded) {
    const ins = d.prepare("INSERT OR IGNORE INTO Stage (id, name, color, position, type) VALUES (?, ?, ?, ?, ?)");
    for (const s of DEFAULT_STAGES) ins.run(...s);
    d.prepare("INSERT OR REPLACE INTO Settings (key, value) VALUES ('pipeline.seeded', '1')").run();
  }
  if (!d.prepare("SELECT value FROM Settings WHERE key = 'companies.backfilled'").get()) {
    d.transaction(() => {
      const cs = d.prepare("SELECT id, company FROM Contact WHERE company IS NOT NULL AND company != ''").all() as { id: string; company: string }[];
      for (const c of cs) d.prepare("UPDATE Contact SET companyId = ? WHERE id = ?").run(companyFor(d, c.company), c.id);
      d.prepare("INSERT OR REPLACE INTO Settings (key, value) VALUES ('companies.backfilled', '1')").run();
    })();
  }
  // One-time: give every existing lead a contact
  if (!d.prepare("SELECT value FROM Settings WHERE key = 'contacts.backfilled'").get()) {
    d.transaction(() => {
      const rows = d.prepare("SELECT * FROM Lead ORDER BY createdAt ASC").all() as FullLead[];
      for (const l of rows) { try { ensureContact(d, l); } catch (e) { console.warn("[contacts] backfill", e); } }
      d.prepare("INSERT OR REPLACE INTO Settings (key, value) VALUES ('contacts.backfilled', '1')").run();
    })();
  }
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
  type: StageType;
}

export type StageType = "open" | "qualified" | "won" | "lost";
export const STAGE_TYPES: StageType[] = ["open", "qualified", "won", "lost"];

export interface Lead {
  id: string;
  name: string;
  company: string | null;
  value: number;
  phone: string | null;
  email: string | null;
  /** JSON arrays of additional numbers / addresses */
  extraPhones?: string | null;
  extraEmails?: string | null;
  /** Personal / Business / Home / Other for the main phone and email */
  phoneLabel?: string | null;
  emailLabel?: string | null;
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
  /** User id of the teammate who owns this lead (null = unassigned) */
  assignedTo: string | null;
  /** When the next follow-up is due (ISO), set by the owner */
  nextFollowUpAt?: string | null;
  /** Why the lead was lost (set when moved to a Lost stage) */
  lostReason?: string | null;
  /** Labels, stored as a JSON array of strings */
  tags?: string | null;
  /** First time someone replied (WhatsApp/email/note) — drives response-time reports */
  firstResponseAt?: string | null;
  /** The master Contact this lead belongs to */
  contactId?: string | null;
  /** Branch (outlet) this lead belongs to, set from its PIN code or by hand */
  branchId?: string | null;
  /** JSON array of extra owner ids */
  coOwners?: string | null;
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
  /** open | closed: a new message from the customer reopens it */
  status?: "open" | "closed";
  closedAt?: string | null;
  /** they replied STOP: broadcasts skip them */
  optedOut?: number;
  /** whatsapp | instagram | messenger */
  channel?: string;
  /** Instagram @username */
  handle?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  waMessageId: string | null;
  /** Why WhatsApp didn't deliver it (from Meta's failed status) */
  error?: string | null;
  /** note = a private team note, never sent to the customer */
  direction: "inbound" | "outbound" | "note";
  type: string;
  body: string | null;
  mediaUrl: string | null;
  /** user id, "auto" (auto-reply), "broadcast" or "sequence" (automated WhatsApp messages) */
  sentBy?: string | null;
  /** our emoji reaction, and the customer's */
  reaction?: string | null;
  theirReaction?: string | null;
  /** WhatsApp media id, the file's mime type / name / size, and whether it has been saved: pending | ready | failed */
  mediaId: string | null;
  mediaMime: string | null;
  mediaName: string | null;
  mediaSize: number | null;
  mediaState: "pending" | "ready" | "failed" | null;
  /** A voice note's words, written out by AI */
  transcript?: string | null;
  /** WhatsApp id of the message this one replies to */
  replyToWaId?: string | null;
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

  findById(id: string): Stage | null {
    return (getDb().prepare("SELECT * FROM Stage WHERE id = ?").get(id) as Stage) ?? null;
  },

  /** First stage in the pipeline — where new leads land. */
  first(): Stage | null {
    return (getDb().prepare("SELECT * FROM Stage ORDER BY position ASC LIMIT 1").get() as Stage) ?? null;
  },

  create(data: { name: string; color?: string; type?: StageType }): Stage {
    const d = getDb();
    const pos = ((d.prepare("SELECT MAX(position) AS m FROM Stage").get() as { m: number | null }).m ?? -1) + 1;
    const id = createId();
    d.prepare("INSERT INTO Stage (id, name, color, position, type) VALUES (?, ?, ?, ?, ?)").run(
      id, data.name, data.color ?? "#64748b", pos, data.type ?? "open"
    );
    return stage.findById(id)!;
  },

  update(id: string, data: Partial<Pick<Stage, "name" | "color" | "type">>) {
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const k of ["name", "color", "type"] as const) {
      if (data[k] !== undefined) { sets.push(`${k} = ?`); vals.push(data[k]); }
    }
    if (sets.length) getDb().prepare(`UPDATE Stage SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    return stage.findById(id);
  },

  /** ids = every stage id in the new left-to-right order. */
  reorder(ids: string[]) {
    const d = getDb();
    const up = d.prepare("UPDATE Stage SET position = ? WHERE id = ?");
    d.transaction(() => ids.forEach((id, i) => up.run(i, id)))();
  },

  /** Deletes a stage, moving its leads to `moveTo`. */
  remove(id: string, moveTo: string) {
    const d = getDb();
    d.transaction(() => {
      d.prepare("UPDATE Lead SET stageId = ? WHERE stageId = ?").run(moveTo, id);
      d.prepare("DELETE FROM Stage WHERE id = ?").run(id);
      const rest = d.prepare("SELECT id FROM Stage ORDER BY position ASC").all() as { id: string }[];
      const up = d.prepare("UPDATE Stage SET position = ? WHERE id = ?");
      rest.forEach((r, i) => up.run(i, r.id));
    })();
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

// --------------- Contact ---------------

export type Contact = {
  id: string; name: string; phone: string | null; phoneKey: string | null; email: string | null; emailKey: string | null;
  company: string | null; companyId: string | null; labels: string | null; notes: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
  jobTitle?: string | null; department?: string | null; altPhone?: string | null; altEmail?: string | null; preferredChannel?: string | null;
  linkedin?: string | null; birthday?: string | null; source?: string | null; ownerId?: string | null;
} & Billing;
export type ContactRow = Contact & { leadCount: number };

export const DEFAULT_CONTACT_LABELS = ["Customer", "Prospect", "Lead", "Partner", "Vendor"];

const phoneKeyOf = (p: string | null | undefined) => { const t = (p ?? "").replace(/\D/g, "").slice(-10); return t.length >= 7 ? t : null; };
const emailKeyOf = (e: string | null | undefined) => { const t = (e ?? "").trim().toLowerCase(); return t.includes("@") ? t : null; };
const labelsOf = (raw: string | null | undefined): string[] => { try { return raw ? cleanTags(JSON.parse(raw)) : []; } catch { return []; } };
const hasLabel = (ls: string[], l: string) => ls.some((x) => x.toLowerCase() === l.toLowerCase());

export type Company = { id: string; name: string; nameKey: string; website: string | null; phone: string | null; email: string | null; notes: string | null; labels: string | null; createdAt: string; updatedAt: string;
  industry?: string | null; size?: string | null; altPhone?: string | null; linkedin?: string | null; source?: string | null; ownerId?: string | null } & Billing;
const companyKeyOf = (n: string | null | undefined) => (n ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Find a company by name (case-insensitive) or create it. */
function companyFor(d: Database.Database, name: string | null | undefined): string | null {
  const key = companyKeyOf(name);
  if (!key) return null;
  const hit = d.prepare("SELECT id FROM Company WHERE nameKey = ?").get(key) as { id: string } | undefined;
  if (hit) return hit.id;
  const id = createId(), now = new Date().toISOString();
  d.prepare("INSERT INTO Company (id, name, nameKey, createdAt, updatedAt) VALUES (?,?,?,?,?)").run(id, (name ?? "").trim().replace(/\s+/g, " ").slice(0, 200), key, now, now);
  return id;
}

function findContactMatch(d: Database.Database, phone?: string | null, email?: string | null): Contact | null {
  const pk = phoneKeyOf(phone), ek = emailKeyOf(email);
  if (pk) { const r = d.prepare("SELECT * FROM Contact WHERE phoneKey = ? ORDER BY createdAt ASC").get(pk) as Contact | undefined; if (r) return r; }
  if (ek) { const r = d.prepare("SELECT * FROM Contact WHERE emailKey = ? ORDER BY createdAt ASC").get(ek) as Contact | undefined; if (r) return r; }
  return null;
}

/** Link a lead to its contact (creating one if needed), fill blanks, and keep Lead → Prospect → Customer labels in step with the pipeline. */
function ensureContact(d: Database.Database, l: FullLead): string {
  const now = new Date().toISOString();
  const stageType = (d.prepare("SELECT type FROM Stage WHERE id = ?").get(l.stageId) as { type: string } | undefined)?.type ?? "open";
  let c = l.contactId ? (d.prepare("SELECT * FROM Contact WHERE id = ?").get(l.contactId) as Contact | undefined) ?? null : null;
  if (!c) c = findContactMatch(d, l.phone, l.email);
  if (!c) {
    const id = createId();
    d.prepare("INSERT INTO Contact (id, name, phone, phoneKey, email, emailKey, company, labels, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, l.name, l.phone, phoneKeyOf(l.phone), l.email, emailKeyOf(l.email), l.company, JSON.stringify(["Lead"]), l.assignedTo ?? null, l.createdAt ?? now, now);
    c = d.prepare("SELECT * FROM Contact WHERE id = ?").get(id) as Contact;
  }
  let labels = labelsOf(c.labels);
  if (!labels.length) labels = ["Lead"];
  if (stageType === "won") {
    labels = labels.filter((x) => !["lead", "prospect"].includes(x.toLowerCase()));
    if (!hasLabel(labels, "Customer")) labels.push("Customer");
  } else if (stageType === "qualified" && !hasLabel(labels, "Customer") && !hasLabel(labels, "Prospect")) {
    labels = labels.filter((x) => x.toLowerCase() !== "lead");
    labels.push("Prospect");
  }
  const fill = (cur: string | null, v: string | null | undefined) => (cur && cur.trim() ? cur : v || cur);
  const phone = fill(c.phone, l.phone), email = fill(c.email, l.email), company = fill(c.company, l.company);
  d.prepare("UPDATE Contact SET phone=?, phoneKey=?, email=?, emailKey=?, company=?, companyId=?, labels=?, updatedAt=? WHERE id=?")
    .run(phone, phoneKeyOf(phone), email, emailKeyOf(email), company, c.companyId ?? companyFor(d, company), JSON.stringify(cleanTags(labels)), now, c.id);
  if (l.contactId !== c.id) d.prepare("UPDATE Lead SET contactId = ? WHERE id = ?").run(c.id, l.id);
  return c.id;
}

export const contact = {
  /** Contacts a user may see: admins all; members those on their own leads or that they added. */
  list(user: { id: string; role: string; appRoles?: AppRoles | string | null }, opts: { label?: string; q?: string; limit?: number; offset?: number } = {}) {
    const d = getDb();
    const admin = seesAll(user);
    const rows = d.prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM Lead l WHERE l.contactId = c.id AND (? = 1 OR l.assignedTo = ?)) AS leadCount FROM Contact c
       WHERE (? = 1 OR c.createdBy = ? OR c.id IN (SELECT contactId FROM Lead WHERE assignedTo = ? AND contactId IS NOT NULL))
       ORDER BY c.updatedAt DESC`).all(admin ? 1 : 0, user.id, admin ? 1 : 0, user.id, user.id) as ContactRow[];
    const counts: Record<string, number> = {};
    for (const r of rows) for (const l of labelsOf(r.labels)) counts[l] = (counts[l] ?? 0) + 1;
    const q = (opts.q ?? "").trim().toLowerCase();
    const qDigits = q.replace(/\D/g, "");
    let out = rows;
    if (opts.label) out = out.filter((r) => hasLabel(labelsOf(r.labels), opts.label!));
    if (q) out = out.filter((r) => [r.name, r.email, r.company, r.phone].some((v) => (v ?? "").toLowerCase().includes(q)) || (qDigits.length >= 3 && (r.phoneKey ?? "").includes(qDigits)));
    const total = out.length;
    const offset = Math.max(0, opts.offset ?? 0), limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    return { contacts: out.slice(offset, offset + limit), total, all: rows.length, counts };
  },

  findById(id: string): ContactRow | null {
    return (getDb().prepare("SELECT c.*, (SELECT COUNT(*) FROM Lead l WHERE l.contactId = c.id) AS leadCount FROM Contact c WHERE c.id = ?").get(id) as ContactRow) ?? null;
  },

  findMatch(phone?: string | null, email?: string | null): Contact | null { return findContactMatch(getDb(), phone, email); },

  /** Add a contact by hand. If the phone/email already belongs to someone, that contact is returned instead. */
  create(data: { name: string; phone?: string | null; email?: string | null; company?: string | null; notes?: string | null; labels?: string[]; createdBy?: string | null }): { contact: Contact; existing: boolean } {
    const d = getDb();
    const match = findContactMatch(d, data.phone, data.email);
    if (match) return { contact: match, existing: true };
    const id = createId(), now = new Date().toISOString();
    d.prepare("INSERT INTO Contact (id, name, phone, phoneKey, email, emailKey, company, companyId, labels, notes, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, data.name, data.phone || null, phoneKeyOf(data.phone), data.email || null, emailKeyOf(data.email), data.company || null, companyFor(d, data.company),
        JSON.stringify(cleanTags(data.labels ?? [])), data.notes || null, data.createdBy ?? null, now, now);
    return { contact: d.prepare("SELECT * FROM Contact WHERE id = ?").get(id) as Contact, existing: false };
  },

  /** Billing details used on invoices (GSTIN, billing address). Undefined keeps the current value. */
  setBilling(id: string, data: Billing) { setBillingOn("Contact", id, data); },
  /** Core fields (job title, owner…): only the keys given; null clears */
  setCore(id: string, data: Record<string, string | null>) { setCoreOn("Contact", PERSON_KEYS, id, data); },

  update(id: string, data: { name?: string; phone?: string | null; email?: string | null; company?: string | null; notes?: string | null; labels?: string[] }): Contact | null {
    const d = getDb();
    const cur = d.prepare("SELECT * FROM Contact WHERE id = ?").get(id) as Contact | undefined;
    if (!cur) return null;
    const phone = data.phone !== undefined ? data.phone || null : cur.phone;
    const email = data.email !== undefined ? data.email || null : cur.email;
    const company = data.company !== undefined ? data.company || null : cur.company;
    d.prepare("UPDATE Contact SET name=?, phone=?, phoneKey=?, email=?, emailKey=?, company=?, companyId=?, notes=?, labels=?, updatedAt=? WHERE id=?")
      .run(data.name ?? cur.name, phone, phoneKeyOf(phone), email, emailKeyOf(email),
        company, data.company !== undefined ? companyFor(d, company) : cur.companyId,
        data.notes !== undefined ? data.notes || null : cur.notes,
        data.labels ? JSON.stringify(cleanTags(data.labels)) : cur.labels, new Date().toISOString(), id);
    return d.prepare("SELECT * FROM Contact WHERE id = ?").get(id) as Contact;
  },

  /** Leads linked to a contact (oldest first). */
  linkedLeads(contactId: string): FullLead[] {
    return getDb().prepare("SELECT * FROM Lead WHERE contactId = ? ORDER BY createdAt DESC").all(contactId) as FullLead[];
  },

  /** Link a lead (by id) to its contact, creating the contact if needed. */
  ensureForLead(leadId: string): string | null {
    const d = getDb();
    const l = d.prepare("SELECT * FROM Lead WHERE id = ?").get(leadId) as FullLead | undefined;
    return l ? ensureContact(d, l) : null;
  },

  delete(id: string) {
    const d = getDb();
    d.transaction(() => {
      d.prepare("UPDATE Lead SET contactId = NULL WHERE contactId = ?").run(id);
      d.prepare("DELETE FROM Contact WHERE id = ?").run(id);
    })();
  },
};

export const activity = {
  /** Something a person did that counts towards streaks and the leaderboard: reply | fast | task | win | stage */
  add(userId: string, kind: "reply" | "fast" | "task" | "win" | "stage", leadId?: string | null, value?: number | null) {
    try {
      getDb().prepare("INSERT INTO Activity (id, userId, kind, leadId, value, createdAt) VALUES (?,?,?,?,?,?)")
        .run(createId(), userId, kind, leadId ?? null, value ?? null, new Date().toISOString());
    } catch (e) { console.warn("[activity]", e); }
  },
  since(iso: string): { userId: string; kind: string; leadId: string | null; value: number | null; createdAt: string }[] {
    return getDb().prepare("SELECT userId, kind, leadId, value, createdAt FROM Activity WHERE createdAt >= ? ORDER BY createdAt ASC").all(iso) as never;
  },
  forUser(userId: string): { kind: string; value: number | null; createdAt: string }[] {
    return getDb().prepare("SELECT kind, value, createdAt FROM Activity WHERE userId = ? ORDER BY createdAt ASC").all(userId) as never;
  },
};

export const company = {
  /** Companies on contacts this user can see (admins: all), with contact counts. */
  list(user: { id: string; role: string; appRoles?: AppRoles | string | null }, q = "") {
    const admin = seesAll(user);
    const rows = getDb().prepare(
      `SELECT co.*, (SELECT COUNT(*) FROM Contact c WHERE c.companyId = co.id) AS contactCount FROM Company co
       WHERE (? = 1 OR co.id IN (SELECT c.companyId FROM Contact c WHERE c.companyId IS NOT NULL AND (c.createdBy = ? OR c.id IN (SELECT contactId FROM Lead WHERE assignedTo = ? AND contactId IS NOT NULL))))
       ORDER BY co.name COLLATE NOCASE`).all(admin ? 1 : 0, user.id, user.id) as (Company & { contactCount: number })[];
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => [r.name, r.website, r.email, r.phone, r.billingName, r.gstin, r.labels].some((v) => (v ?? "").toLowerCase().includes(t))) : rows;
  },
  findById(id: string): Company | null { return (getDb().prepare("SELECT * FROM Company WHERE id = ?").get(id) as Company) ?? null; },
  contacts(id: string): Contact[] { return getDb().prepare("SELECT * FROM Contact WHERE companyId = ? ORDER BY name COLLATE NOCASE").all(id) as Contact[]; },
  create(data: { name: string; website?: string | null; phone?: string | null; email?: string | null; notes?: string | null; labels?: string[] }): { company: Company; existing: boolean } {
    const d = getDb();
    const key = companyKeyOf(data.name);
    const hit = d.prepare("SELECT * FROM Company WHERE nameKey = ?").get(key) as Company | undefined;
    if (hit) return { company: hit, existing: true };
    const id = createId(), now = new Date().toISOString();
    d.prepare("INSERT INTO Company (id, name, nameKey, website, phone, email, notes, labels, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, data.name.trim().replace(/\s+/g, " "), key, data.website || null, data.phone || null, data.email || null, data.notes || null, JSON.stringify(cleanTags(data.labels ?? [])), now, now);
    return { company: d.prepare("SELECT * FROM Company WHERE id = ?").get(id) as Company, existing: false };
  },
  update(id: string, data: { name?: string; website?: string | null; phone?: string | null; email?: string | null; notes?: string | null; labels?: string[] }): Company | null {
    const d = getDb();
    const cur = d.prepare("SELECT * FROM Company WHERE id = ?").get(id) as Company | undefined;
    if (!cur) return null;
    const name = data.name ? data.name.trim().replace(/\s+/g, " ") : cur.name;
    const dup = d.prepare("SELECT id FROM Company WHERE nameKey = ? AND id != ?").get(companyKeyOf(name), id);
    if (dup) throw new Error("Another company already has that name");
    d.transaction(() => {
      d.prepare("UPDATE Company SET name=?, nameKey=?, website=?, phone=?, email=?, notes=?, updatedAt=? WHERE id=?")
        .run(name, companyKeyOf(name), data.website !== undefined ? data.website || null : cur.website, data.phone !== undefined ? data.phone || null : cur.phone,
          data.email !== undefined ? data.email || null : cur.email, data.notes !== undefined ? data.notes || null : cur.notes, new Date().toISOString(), id);
      if (data.labels) d.prepare("UPDATE Company SET labels = ? WHERE id = ?").run(JSON.stringify(cleanTags(data.labels)), id);
      d.prepare("UPDATE Contact SET company = ? WHERE companyId = ?").run(name, id);
    })();
    return d.prepare("SELECT * FROM Company WHERE id = ?").get(id) as Company;
  },
  delete(id: string) {
    const d = getDb();
    d.transaction(() => { d.prepare("UPDATE Contact SET companyId = NULL WHERE companyId = ?").run(id); d.prepare("DELETE FROM Company WHERE id = ?").run(id); })();
  },
  setBilling(id: string, data: Billing) { setBillingOn("Company", id, data); },
  setCore(id: string, data: Record<string, string | null>) { setCoreOn("Company", COMPANY_KEYS, id, data); },
};

function setCoreOn(table: "Contact" | "Company", allowed: string[], id: string, data: Record<string, string | null>) {
  const keys = allowed.filter((k) => data[k] !== undefined);
  if (!keys.length) return;
  getDb().prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")}, updatedAt = ? WHERE id = ?`).run(...keys.map((k) => data[k] ?? null), new Date().toISOString(), id);
}

/** Write billing details (only the keys given; null clears) to a person or a business. */
function setBillingOn(table: "Contact" | "Company", id: string, data: Billing) {
  const keys = BILLING_KEYS.filter((k) => data[k] !== undefined);
  if (!keys.length) return;
  getDb().prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")}, updatedAt = ? WHERE id = ?`)
    .run(...keys.map((k) => data[k] ?? null), new Date().toISOString(), id);
}

// --------------- Lead ---------------

export const lead = {
  findById(id: string): FullLead | null {
    return (getDb().prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead) ?? null;
  },

  /** Existing lead whose phone ends with the same last 10 digits (ignores +91, spaces, dashes). */
  findByPhone(phone: string): FullLead | null {
    const tail = leadPhoneKey(phone);
    if (tail.length < 7) return null;
    const rows = getDb().prepare("SELECT * FROM Lead WHERE phone IS NOT NULL OR extraPhones IS NOT NULL ORDER BY createdAt ASC").all() as FullLead[];
    return rows.find((l) => allPhones(l).some((p) => leadPhoneKey(p) === tail)) ?? null;
  },

  create(
    data: { name: string; value?: number; source?: string; stageId?: string; assignedTo?: string | null; createdAt?: string } & Partial<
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
      ...(data.assignedTo ? { assignedTo: data.assignedTo } : {}),
      // A lead imported later (e.g. from Meta) keeps the time it was really created
      createdAt: data.createdAt && !Number.isNaN(Date.parse(data.createdAt)) ? new Date(data.createdAt).toISOString() : now,
      updatedAt: now,
    };
    const textCols = ["company", "phone", "email", "notes", "utmSource", "utmMedium", "utmCampaign", "utmContent", "utmTerm", "fbclid", "gclid", ...LEAD_TRACKING_COLUMNS];
    for (const c of textCols) {
      const v = (data as Record<string, unknown>)[c];
      if (v !== undefined && v !== null && v !== "") row[c] = String(v);
    }
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO Lead (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => row[c]));
    const created = db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
    try { ensureContact(db, created); } catch (e) { console.warn("[contacts] link failed", e); }
    return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
  },

  update(
    id: string,
    data: Partial<Pick<Lead, "name" | "company" | "value" | "phone" | "email" | "extraPhones" | "extraEmails" | "phoneLabel" | "emailLabel" | "stageId" | "assignedTo" | "nextFollowUpAt" | "lostReason" | "firstResponseAt" | "tags" | "branchId" | "coOwners"> & { followUpRemindedAt: string | null } & Partial<Record<"address" | "city" | "state" | "zip", string | null>>>
  ): FullLead {
    const db = getDb();
    const now = new Date().toISOString();
    // Column names come from the caller's object keys: only known columns may be set, whatever the caller passes
    const entries = Object.entries(data).filter(([k, v]) => v !== undefined && LEAD_UPDATE_COLUMNS.has(k));
    const fields = entries.map(([k]) => `${k} = ?`);
    if (fields.length === 0) {
      return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
    }
    const values = entries.map(([, v]) => v);
    const stageMoved = data.stageId !== undefined && (db.prepare("SELECT stageId FROM Lead WHERE id = ?").get(id) as { stageId: string } | undefined)?.stageId !== data.stageId;
    db.prepare(
      `UPDATE Lead SET ${fields.join(", ")}${stageMoved ? ", stageChangedAt = ?" : ""}, updatedAt = ? WHERE id = ?`
    ).run(...values, ...(stageMoved ? [now] : []), now, id);
    const updated = db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
    if (stageMoved || ["name", "phone", "email", "company"].some((k) => k in data)) {
      try { ensureContact(db, updated); } catch (e) { console.warn("[contacts] link failed", e); }
    }
    return db.prepare("SELECT * FROM Lead WHERE id = ?").get(id) as FullLead;
  },

  /** Fill customer-data columns (city, state, zip, country) only where they are still empty. */
  fillContact(id: string, values: Partial<Record<"address" | "city" | "state" | "zip" | "country", string>>) {
    for (const [k, v] of Object.entries(values)) {
      if (!["address", "city", "state", "zip", "country"].includes(k) || !v) continue;
      getDb().prepare(`UPDATE Lead SET ${k} = ? WHERE id = ? AND (${k} IS NULL OR ${k} = '')`).run(v, id);
    }
  },

  /** Replace the "other form fields" blob (JSON) of a lead. */
  setExtra(id: string, json: string | null) { getDb().prepare("UPDATE Lead SET extra = ? WHERE id = ?").run(json, id); },

  /** Merge custom-field values into a lead. Empty string / null removes a value. */
  setCustom(id: string, values: Record<string, unknown>): FullLead | null {
    const d = getDb();
    const row = d.prepare("SELECT custom FROM Lead WHERE id = ?").get(id) as { custom: string | null } | undefined;
    if (!row) return null;
    let cur: Record<string, string> = {};
    try { cur = row.custom ? JSON.parse(row.custom) : {}; } catch { cur = {}; }
    for (const [k, v] of Object.entries(values)) {
      if (v === null || v === undefined || String(v).trim() === "") delete cur[k];
      else cur[k] = String(v).trim().slice(0, 5000);
    }
    d.prepare("UPDATE Lead SET custom = ?, updatedAt = ? WHERE id = ?").run(
      Object.keys(cur).length ? JSON.stringify(cur) : null, new Date().toISOString(), id
    );
    return lead.findById(id);
  },

  /** Open leads whose follow-up time has passed and nobody has been reminded yet. */
  dueFollowUps(nowIso: string): FullLead[] {
    return getDb().prepare(
      `SELECT l.* FROM Lead l JOIN Stage s ON s.id = l.stageId
       WHERE l.nextFollowUpAt IS NOT NULL AND l.nextFollowUpAt <= ? AND l.followUpRemindedAt IS NULL AND s.type NOT IN ('won','lost')`).all(nowIso) as FullLead[];
  },
  markFollowUpReminded(id: string) { getDb().prepare("UPDATE Lead SET followUpRemindedAt = ? WHERE id = ?").run(new Date().toISOString(), id); },

  /** First human reply to a lead; used for response-time reports. With `userId`, the reply also counts towards streaks and points. */
  markResponded(id: string, userId?: string | null) {
    const d = getDb();
    const now = new Date().toISOString();
    const first = d.prepare("UPDATE Lead SET firstResponseAt = ? WHERE id = ? AND firstResponseAt IS NULL").run(now, id).changes > 0;
    if (!userId) return;
    const l = d.prepare("SELECT createdAt FROM Lead WHERE id = ?").get(id) as { createdAt: string } | undefined;
    activity.add(userId, "reply", id);
    if (first && l && Date.parse(now) - Date.parse(l.createdAt) <= 5 * 60000) activity.add(userId, "fast", id);
  },

  /** Leads sharing this phone (last 10 digits) or email. */
  findDuplicates(phone?: string | null, email?: string | null, excludeId?: string, extraPhones: string[] = [], extraEmails: string[] = []): FullLead[] {
    const out: FullLead[] = [];
    const tails = [phone, ...extraPhones].map(leadPhoneKey).filter((t) => t.length >= 7);
    const mails = [email, ...extraEmails].map(leadEmailKey).filter(Boolean);
    if (!tails.length && !mails.length) return out;
    const rows = getDb().prepare("SELECT * FROM Lead WHERE phone IS NOT NULL OR email IS NOT NULL OR extraPhones IS NOT NULL OR extraEmails IS NOT NULL").all() as FullLead[];
    for (const l of rows) {
      if (l.id === excludeId) continue;
      const samePhone = allPhones(l).some((p) => tails.includes(leadPhoneKey(p)));
      const sameMail = allEmails(l).some((m) => mails.includes(leadEmailKey(m)));
      if (samePhone || sameMail) out.push(l);
    }
    return out;
  },

  /** Fold `fromId` into `intoId`: history, tasks, files and chats move over; blank fields are filled; `fromId` is removed. */
  merge(intoId: string, fromId: string) {
    const d = getDb();
    d.transaction(() => {
      const a = d.prepare("SELECT * FROM Lead WHERE id = ?").get(intoId) as Record<string, unknown>;
      const b = d.prepare("SELECT * FROM Lead WHERE id = ?").get(fromId) as Record<string, unknown>;
      if (!a || !b) throw new Error("Lead not found");
      const fill: string[] = [], vals: unknown[] = [];
      for (const [k, v] of Object.entries(b)) {
        if (["id", "createdAt", "updatedAt", "stageId", "name", "source"].includes(k)) continue;
        if ((a[k] === null || a[k] === undefined || a[k] === "") && v !== null && v !== "") { fill.push(`${k} = ?`); vals.push(v); }
      }
      if (fill.length) d.prepare(`UPDATE Lead SET ${fill.join(", ")} WHERE id = ?`).run(...vals, intoId);
      // Keep every number and address from both leads
      const ap = a.phone as string | null, ae = a.email as string | null;
      const mp = cleanExtras([...parseEntries(a.extraPhones as string | null), ...parseEntries(b.extraPhones as string | null), { v: b.phone, label: b.phoneLabel }], "phone", ap);
      const me = cleanExtras([...parseEntries(a.extraEmails as string | null), ...parseEntries(b.extraEmails as string | null), { v: b.email, label: b.emailLabel }], "email", ae);
      d.prepare("UPDATE Lead SET extraPhones = ?, extraEmails = ? WHERE id = ?").run(mp.length ? JSON.stringify(mp) : null, me.length ? JSON.stringify(me) : null, intoId);
      for (const t of ["LeadNote", "LeadAttachment", "Task", "Conversation"]) d.prepare(`UPDATE ${t} SET leadId = ? WHERE leadId = ?`).run(intoId, fromId);
      d.prepare("UPDATE Activity SET leadId = ? WHERE leadId = ?").run(intoId, fromId);
      d.prepare("UPDATE ManualLeadEvent SET leadId = ? WHERE leadId = ?").run(intoId, fromId);
      d.prepare("UPDATE OR IGNORE MetaLead SET leadId = ? WHERE leadId = ?").run(intoId, fromId);
      d.prepare("UPDATE InboundReceipt SET leadId = ? WHERE leadId = ?").run(intoId, fromId);
      d.prepare("DELETE FROM ConversionEvent WHERE leadId = ?").run(fromId);
      d.prepare("DELETE FROM Lead WHERE id = ?").run(fromId);
    })();
    getDb().prepare("INSERT INTO LeadNote (id, leadId, userId, kind, body, createdAt) VALUES (?, ?, NULL, 'system', 'Merged a duplicate lead into this one', ?)").run(createId(), intoId, new Date().toISOString());
  },

  /** Move every lead owned by `from` to `to` (null = unassign). Returns how many moved. */
  reassignAll(from: string, to: string | null): number {
    return getDb().prepare("UPDATE Lead SET assignedTo = ?, updatedAt = ? WHERE assignedTo = ?").run(to, new Date().toISOString(), from).changes;
  },

  delete(id: string) {
    const db = getDb();
    const files = db.prepare("SELECT id FROM LeadAttachment WHERE leadId = ?").all(id) as { id: string }[];
    for (const f of files) { try { fs.rmSync(path.join(UPLOAD_DIR, safeFileId(f.id)), { force: true }); } catch {} }
    // Unlink WhatsApp conversations first, otherwise the FK blocks the delete
    db.transaction(() => {
      db.prepare("UPDATE Conversation SET leadId = NULL, updatedAt = ? WHERE leadId = ?").run(new Date().toISOString(), id);
      db.prepare("DELETE FROM Lead WHERE id = ?").run(id);
    })();
  },
};

// --------------- Conversation ---------------

export const conversation = {
  /** Remove a chat and all its messages and notes (WhatsApp keeps its own copy on the phones). */
  delete(id: string) {
    const d = getDb();
    d.transaction(() => {
      d.prepare("DELETE FROM Message WHERE conversationId = ?").run(id);
      try { d.prepare("DELETE FROM WaFlow WHERE conversationId = ?").run(id); } catch { /* no bot table yet */ }
      d.prepare("DELETE FROM Conversation WHERE id = ?").run(id);
    })();
  },
  findMany(filter: { leadId?: string } = {}): (Conversation & { lead: Lead | null })[] {
    const db = getDb();
    const convs = (filter.leadId
      ? db.prepare("SELECT * FROM Conversation WHERE leadId = ? ORDER BY lastMsgAt DESC, createdAt DESC").all(filter.leadId)
      : db.prepare("SELECT * FROM Conversation ORDER BY lastMsgAt DESC, createdAt DESC").all()) as Conversation[];
    return convs.map((c) => ({
      ...c,
      lead: c.leadId
        ? (db.prepare("SELECT * FROM Lead WHERE id = ?").get(c.leadId) as Lead)
        : null,
    }));
  },

  /** The inbox list: one query, only what the list shows (a short preview and the lead's id/name/owner). */
  listForInbox(): (Conversation & { lead: { id: string; name: string; company: string | null; assignedTo: string | null; branchId: string | null; coOwners: string | null } | null })[] {
    const rows = getDb().prepare(
      `SELECT c.id, c.waId, c.leadId, c.name, c.phone, substr(c.lastMsg, 1, 160) AS lastMsg, c.lastMsgAt, c.unread, c.status, c.optedOut, c.channel, c.handle, c.createdAt, c.updatedAt,
              l.id AS l_id, l.name AS l_name, l.company AS l_company, l.assignedTo AS l_assignedTo, l.branchId AS l_branchId, l.coOwners AS l_coOwners
       FROM Conversation c LEFT JOIN Lead l ON l.id = c.leadId
       ORDER BY c.lastMsgAt DESC, c.createdAt DESC`
    ).all() as (Conversation & { l_id: string | null; l_name: string; l_company: string | null; l_assignedTo: string | null; l_branchId: string | null; l_coOwners: string | null })[];
    return rows.map(({ l_id, l_name, l_company, l_assignedTo, l_branchId, l_coOwners, ...c }) => ({
      ...c,
      lead: l_id ? { id: l_id, name: l_name, company: l_company, assignedTo: l_assignedTo, branchId: l_branchId, coOwners: l_coOwners } : null,
    }));
  },

  /** `limit` returns only the newest N messages (oldest first); hasMore says older ones exist. */
  findById(id: string, limit?: number): (Conversation & { lead: Lead | null; messages: Message[]; hasMore: boolean; lastInboundAt: string | null }) | null {
    const db = getDb();
    const conv = db.prepare("SELECT * FROM Conversation WHERE id = ?").get(id) as Conversation | undefined;
    if (!conv) return null;
    let messages: Message[];
    let hasMore = false;
    if (limit && limit > 0) {
      const rows = db
        .prepare("SELECT * FROM Message WHERE conversationId = ? ORDER BY createdAt DESC, rowid DESC LIMIT ?")
        .all(id, limit + 1) as Message[];
      hasMore = rows.length > limit;
      messages = rows.slice(0, limit).reverse();
    } else {
      messages = db
        .prepare("SELECT * FROM Message WHERE conversationId = ? ORDER BY createdAt ASC")
        .all(id) as Message[];
    }
    const lastIn = db
      .prepare("SELECT createdAt FROM Message WHERE conversationId = ? AND direction = 'inbound' AND COALESCE(sentBy, '') <> 'held' ORDER BY createdAt DESC LIMIT 1")
      .get(id) as { createdAt: string } | undefined;
    const leadRow = conv.leadId
      ? (db.prepare("SELECT * FROM Lead WHERE id = ?").get(conv.leadId) as Lead)
      : null;
    return { ...conv, lead: leadRow, messages, hasMore, lastInboundAt: lastIn?.createdAt ?? null };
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

  /** Mark a chat unread (shows a badge) or read. */
  setUnread(id: string, unread: boolean) {
    getDb().prepare("UPDATE Conversation SET unread = ?, updatedAt = ? WHERE id = ?")
      .run(unread ? 1 : 0, new Date().toISOString(), id);
  },

  setStatus(id: string, status: "open" | "closed") {
    const now = new Date().toISOString();
    getDb().prepare("UPDATE Conversation SET status = ?, closedAt = ?, updatedAt = ? WHERE id = ?").run(status, status === "closed" ? now : null, now, id);
  },

  setOptedOut(id: string, out: boolean) {
    getDb().prepare("UPDATE Conversation SET optedOut = ?, updatedAt = ? WHERE id = ?").run(out ? 1 : 0, new Date().toISOString(), id);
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

const MEDIA_LABELS: Record<string, string> = {
  image: "📷 Photo", video: "🎥 Video", audio: "🎤 Voice message", document: "📄 Document",
  sticker: "Sticker", location: "📍 Location", contacts: "👤 Contact",
};

export const message = {
  create(data: {
    conversationId: string;
    waMessageId?: string | null;
    direction: "inbound" | "outbound";
    type?: string;
    body?: string | null;
    mediaUrl?: string | null;
    mediaId?: string | null;
    mediaMime?: string | null;
    mediaName?: string | null;
    mediaSize?: number | null;
    mediaState?: "pending" | "ready" | "failed" | null;
    replyToWaId?: string | null;
    status?: string;
    sentBy?: string | null;
    /** original time of a synced (history / phone-sent) message */
    createdAt?: string;
    /** synced messages don't raise the unread count */
    quiet?: boolean;
  }): Message {
    const db = getDb();
    const id = createId();
    const now = data.createdAt ?? new Date().toISOString();
    db.prepare(
      `INSERT INTO Message (id, conversationId, waMessageId, direction, type, body, mediaUrl, mediaId, mediaMime, mediaName, mediaSize, mediaState, replyToWaId, status, sentBy, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      data.conversationId,
      data.waMessageId ?? null,
      data.direction,
      data.type ?? "text",
      data.body ?? null,
      data.mediaUrl ?? null,
      data.mediaId ?? null,
      data.mediaMime ?? null,
      data.mediaName ?? null,
      data.mediaSize ?? null,
      data.mediaState ?? null,
      data.replyToWaId ?? null,
      data.status ?? (data.direction === "outbound" ? "sent" : "delivered"),
      data.sentBy ?? null,
      now
    );
    // A new customer message reopens a closed chat
    if (data.direction === "inbound" && !data.quiet) db.prepare("UPDATE Conversation SET status = 'open', closedAt = NULL, updatedAt = ? WHERE id = ? AND status = 'closed'").run(new Date().toISOString(), data.conversationId);
    // Update conversation snippet + unread count
    const incUnread = data.direction === "inbound" && !data.quiet ? 1 : 0;
    // an older synced message must not replace a newer chat snippet
    db.prepare(
      `UPDATE Conversation SET lastMsg = ?, lastMsgAt = ?, unread = unread + ?, updatedAt = ? WHERE id = ? AND (lastMsgAt IS NULL OR lastMsgAt <= ?)`
    ).run(data.type === "contacts" && data.body ? `👤 ${data.body.split("\n")[0].split(" · ")[0]}` : data.type === "location" ? `📍 ${data.body && !/^https?:/.test(data.body) ? data.body.split("\n")[0] : "Location"}` : data.body || MEDIA_LABELS[data.type ?? "text"] || "Message", now, incUnread, now, data.conversationId, now);
    // The lead's "last updated" follows its chat too
    if (!data.quiet) db.prepare("UPDATE Lead SET updatedAt = ? WHERE id = (SELECT leadId FROM Conversation WHERE id = ?) AND (updatedAt IS NULL OR updatedAt < ?)").run(now, data.conversationId, now);
    return db.prepare("SELECT * FROM Message WHERE id = ?").get(id) as Message;
  },

  /** A private note in the chat: only the team sees it, and it doesn't change the chat preview. */
  addNote(conversationId: string, userId: string, body: string): Message {
    const d = getDb();
    const id = createId();
    d.prepare("INSERT INTO Message (id, conversationId, direction, type, body, status, sentBy, createdAt) VALUES (?, ?, 'note', 'text', ?, 'sent', ?, ?)")
      .run(id, conversationId, body, userId, new Date().toISOString());
    return d.prepare("SELECT * FROM Message WHERE id = ?").get(id) as Message;
  },

  setReaction(id: string, emoji: string | null, theirs = false) {
    getDb().prepare(`UPDATE Message SET ${theirs ? "theirReaction" : "reaction"} = ? WHERE id = ?`).run(emoji, id);
  },

  findByWaId(waMessageId: string): Message | null {
    return (getDb().prepare("SELECT * FROM Message WHERE waMessageId = ?").get(waMessageId) as Message | undefined) ?? null;
  },

  /** Remove a message from the CRM (WhatsApp can't recall it from the customer's phone) and refresh the chat snippet. */
  delete(id: string) {
    const d = getDb();
    const m = d.prepare("SELECT conversationId FROM Message WHERE id = ?").get(id) as { conversationId: string } | undefined;
    if (!m) return;
    d.prepare("DELETE FROM Message WHERE id = ?").run(id);
    const last = d.prepare("SELECT body, type, createdAt FROM Message WHERE conversationId = ? AND direction != 'note' ORDER BY createdAt DESC, rowid DESC LIMIT 1").get(m.conversationId) as { body: string | null; type: string; createdAt: string } | undefined;
    d.prepare("UPDATE Conversation SET lastMsg = ?, lastMsgAt = ?, updatedAt = ? WHERE id = ?")
      .run(last ? last.body || MEDIA_LABELS[last.type] || "Message" : null, last?.createdAt ?? null, new Date().toISOString(), m.conversationId);
  },

  findById(id: string): Message | null {
    return (getDb().prepare("SELECT * FROM Message WHERE id = ?").get(id) as Message | undefined) ?? null;
  },

  setMedia(id: string, data: { state: "ready" | "failed"; mime?: string | null; size?: number | null }) {
    getDb().prepare("UPDATE Message SET mediaState = ?, mediaMime = COALESCE(?, mediaMime), mediaSize = COALESCE(?, mediaSize) WHERE id = ?")
      .run(data.state, data.mime ?? null, data.size ?? null, id);
  },

  setTranscript(id: string, text: string) {
    getDb().prepare("UPDATE Message SET transcript = ? WHERE id = ?").run(text, id);
  },

  findByConversation(conversationId: string): Message[] {
    const db = getDb();
    return db
      .prepare("SELECT * FROM Message WHERE conversationId = ? ORDER BY createdAt ASC")
      .all(conversationId) as Message[];
  },

  updateStatusByWaId(waMessageId: string, status: string, error?: string | null) {
    if (error) getDb().prepare("UPDATE Message SET status = ?, error = ? WHERE waMessageId = ?").run(status, error.slice(0, 300), waMessageId);
    else getDb().prepare("UPDATE Message SET status = ? WHERE waMessageId = ?").run(status, waMessageId);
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
  userId: string | null;
  createdAt: string;
}

export const pushSubscription = {
  upsert(data: { endpoint: string; p256dh: string; auth: string; userId: string }): boolean {
    return getDb().prepare(`
      INSERT INTO PushSubscription (id, endpoint, p256dh, auth, userId, createdAt)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, userId = excluded.userId
      WHERE PushSubscription.userId = excluded.userId
        OR (rtrim(PushSubscription.auth, '=') = excluded.auth AND rtrim(PushSubscription.p256dh, '=') = excluded.p256dh)
    `).run(createId(), data.endpoint, data.p256dh, data.auth, data.userId).changes > 0;
  },

  findAll(): PushSubscription[] {
    const db = getDb();
    return db.prepare("SELECT * FROM PushSubscription").all() as PushSubscription[];
  },

  /** Legacy unowned subscriptions must be linked at sign-in before receiving private alerts. */
  findForUsers(userIds: string[]): PushSubscription[] {
    const set = new Set(userIds);
    return (getDb().prepare("SELECT * FROM PushSubscription WHERE userId IS NOT NULL").all() as PushSubscription[])
      .filter((s) => !!s.userId && set.has(s.userId));
  },

  delete(endpoint: string, userId?: string) {
    const db = getDb();
    if (userId) db.prepare("DELETE FROM PushSubscription WHERE endpoint = ? AND userId = ?").run(endpoint, userId);
    else db.prepare("DELETE FROM PushSubscription WHERE endpoint = ?").run(endpoint);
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

// --------------- CustomField ---------------

export const CUSTOM_FIELD_TYPES = ["text", "long_text", "number", "url", "select", "date"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export interface CustomField {
  id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  options: string[];
  position: number;
}

type CustomFieldRow = Omit<CustomField, "options"> & { options: string | null };
const toField = (r: CustomFieldRow): CustomField => ({ ...r, options: r.options ? JSON.parse(r.options) : [] });

export const customField = {
  findAll(): CustomField[] {
    return (getDb().prepare("SELECT * FROM CustomField ORDER BY position ASC, createdAt ASC").all() as CustomFieldRow[]).map(toField);
  },

  findById(id: string): CustomField | null {
    const r = getDb().prepare("SELECT * FROM CustomField WHERE id = ?").get(id) as CustomFieldRow | undefined;
    return r ? toField(r) : null;
  },

  findByKey(key: string): CustomField | null {
    const r = getDb().prepare("SELECT * FROM CustomField WHERE key = ?").get(key) as CustomFieldRow | undefined;
    return r ? toField(r) : null;
  },

  create(data: { key: string; label: string; type: CustomFieldType; options?: string[] }): CustomField {
    const d = getDb();
    const id = createId();
    const pos = (d.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM CustomField").get() as { p: number }).p;
    d.prepare("INSERT INTO CustomField (id, key, label, type, options, position) VALUES (?, ?, ?, ?, ?, ?)").run(
      id, data.key, data.label.trim(), data.type, data.options?.length ? JSON.stringify(data.options) : null, pos
    );
    return customField.findById(id)!;
  },

  update(id: string, data: Partial<{ label: string; type: CustomFieldType; options: string[]; position: number }>): CustomField | null {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (data.label !== undefined) { sets.push("label = ?"); vals.push(data.label.trim()); }
    if (data.type !== undefined) { sets.push("type = ?"); vals.push(data.type); }
    if (data.options !== undefined) { sets.push("options = ?"); vals.push(data.options.length ? JSON.stringify(data.options) : null); }
    if (data.position !== undefined) { sets.push("position = ?"); vals.push(data.position); }
    if (sets.length) getDb().prepare(`UPDATE CustomField SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    return customField.findById(id);
  },

  /** Removes the definition. Values already stored on leads are kept (and show again if re-created). */
  delete(id: string) {
    getDb().prepare("DELETE FROM CustomField WHERE id = ?").run(id);
  },
};

// --------------- ConversionEvent ---------------

export type ConversionEventName = "lead" | "qualified" | "converted";
export type ConversionPlatform = "meta" | "google" | "ga4";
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
  totpSecret?: string | null;
  totpEnabled?: number;
  role: "admin" | "user";
  active: number;
  sessionVersion: number;
  apps?: string | null;
  phone?: string | null;
  title?: string | null;
  department?: string | null;
  managerId?: string | null;
  joinedOn?: string | null;
  appRoles?: string | null;
  isOwner?: number;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AppRoles = { crm?: "manager" | "branch" | "sales" | "technician"; invoice?: "accountant" | "sales" | "viewer"; projects?: "manager" | "member"; accounts?: "accountant" | "staff" | "viewer"; hr?: "manager" | "member"; email?: "manager" | "member"; calendar?: "manager" | "member"; inventory?: "manager" | "staff" | "viewer" | "head" | "supervisor" | "qc" | "store" | "dispatch" | "sales" | "procurement" | "accounts" | "auditor" };
export type PublicUser = Omit<User, "passwordHash" | "sessionVersion" | "active" | "totpSecret" | "totpEnabled" | "apps" | "appRoles" | "isOwner"> & {
  active: boolean; totpEnabled: boolean; apps: string[] | null; appRoles: AppRoles; owner: boolean;
};

export const CRM_ROLES = ["manager", "branch", "sales", "technician"] as const;
export const INVOICE_ROLES = ["accountant", "sales", "viewer"] as const;
export const PROJECT_ROLES = ["manager", "member"] as const;
export const HR_ROLES = ["manager", "member"] as const;
export const EMAIL_ROLES = ["manager", "member"] as const;
export const CALENDAR_ROLES = ["manager", "member"] as const;
export const INVENTORY_ROLES = ["manager", "staff", "viewer", "head", "supervisor", "qc", "store", "dispatch", "sales", "procurement", "accounts", "auditor"] as const;
export const ACCOUNTS_ROLES = ["accountant", "staff", "viewer"] as const;

/** Stored app roles; anything missing falls back to the safe default (Sales). */
/** Admins and CRM Managers see everyone's leads, contacts and companies (same rule as lib/access seesAllLeads). */
function seesAll(user: { role: string; appRoles?: AppRoles | string | null }): boolean {
  if (user.role === "admin") return true;
  const r = typeof user.appRoles === "object" && user.appRoles ? user.appRoles : parseAppRoles(user.appRoles as string | null | undefined);
  return r.crm === "manager";
}

export function parseAppRoles(raw: string | null | undefined): AppRoles {
  let o: Record<string, unknown> = {};
  try { o = raw ? JSON.parse(raw) : {}; } catch { /* default */ }
  return {
    crm: (CRM_ROLES as readonly string[]).includes(o.crm as string) ? (o.crm as AppRoles["crm"]) : "sales",
    invoice: (INVOICE_ROLES as readonly string[]).includes(o.invoice as string) ? (o.invoice as AppRoles["invoice"]) : "sales",
    projects: (PROJECT_ROLES as readonly string[]).includes(o.projects as string) ? (o.projects as AppRoles["projects"]) : "member",
    accounts: (ACCOUNTS_ROLES as readonly string[]).includes(o.accounts as string) ? (o.accounts as AppRoles["accounts"]) : "staff",
    inventory: (INVENTORY_ROLES as readonly string[]).includes(o.inventory as string) ? (o.inventory as AppRoles["inventory"]) : "staff",
    hr: (HR_ROLES as readonly string[]).includes(o.hr as string) ? (o.hr as AppRoles["hr"]) : "member",
    email: (EMAIL_ROLES as readonly string[]).includes(o.email as string) ? (o.email as AppRoles["email"]) : "member",
    calendar: (CALENDAR_ROLES as readonly string[]).includes(o.calendar as string) ? (o.calendar as AppRoles["calendar"]) : "member",
  };
}

/** Stored app list -> array, or null for "all apps". */
export function parseUserApps(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try { const a = JSON.parse(raw); return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : null; } catch { return null; }
}

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    active: !!u.active,
    totpEnabled: !!u.totpEnabled,
    apps: u.role === "admin" ? null : parseUserApps(u.apps),
    appRoles: u.role === "admin" ? { crm: "manager", invoice: "accountant", projects: "manager", accounts: "accountant", inventory: "manager" } : parseAppRoles(u.appRoles),
    owner: !!u.isOwner,
    phone: u.phone ?? null, title: u.title ?? null, department: u.department ?? null, managerId: u.managerId ?? null, joinedOn: u.joinedOn ?? null,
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

  /** Hand the Owner role to another active person: they become an admin with every app; the old Owner stays an admin */
  transferOwnership(fromId: string, toId: string) {
    const d = getDb(), now = new Date().toISOString();
    d.transaction(() => {
      d.prepare("UPDATE User SET isOwner = 0, updatedAt = ? WHERE id = ?").run(now, fromId);
      d.prepare("UPDATE User SET isOwner = 1, role = 'admin', apps = NULL, active = 1, updatedAt = ? WHERE id = ?").run(now, toId);
    })();
  },

  findByEmail(email: string): User | null {
    return (getDb().prepare("SELECT * FROM User WHERE email = ?").get(email.trim().toLowerCase()) as User) ?? null;
  },

  findAll(): User[] {
    return getDb().prepare("SELECT * FROM User ORDER BY role ASC, name ASC").all() as User[];
  },

  create(data: { name: string; email: string; passwordHash: string; role: "admin" | "user"; apps?: string[] | null; appRoles?: AppRoles; title?: string | null; phone?: string | null; department?: string | null }): User {
    const d = getDb();
    const id = createId();
    const now = new Date().toISOString();
    d.prepare(
      `INSERT INTO User (id, name, email, passwordHash, role, active, sessionVersion, apps, appRoles, title, phone, department, isOwner, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, data.name.trim(), data.email.trim().toLowerCase(), data.passwordHash, data.role, data.apps ? JSON.stringify(data.apps) : null,
      data.appRoles ? JSON.stringify(data.appRoles) : null, data.title ?? null, data.phone ?? null, data.department ?? null,
      // The very first account is the Owner
      user.count() === 0 ? 1 : 0, now, now);
    return user.findById(id)!;
  },

  update(
    id: string,
    data: Partial<{ name: string; email: string; role: "admin" | "user"; active: boolean; passwordHash: string; bumpSession: boolean; apps: string[] | null; appRoles: AppRoles; phone: string | null; title: string | null; department: string | null; managerId: string | null; joinedOn: string | null }>
  ): User | null {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (data.name !== undefined) { sets.push("name = ?"); vals.push(data.name.trim()); }
    if (data.email !== undefined) { sets.push("email = ?"); vals.push(data.email.trim().toLowerCase()); }
    if (data.role !== undefined) { sets.push("role = ?"); vals.push(data.role); }
    if (data.active !== undefined) { sets.push("active = ?"); vals.push(data.active ? 1 : 0); }
    if (data.passwordHash !== undefined) { sets.push("passwordHash = ?"); vals.push(data.passwordHash); }
    if (data.apps !== undefined) { sets.push("apps = ?"); vals.push(data.apps ? JSON.stringify(data.apps) : null); }
    if (data.appRoles !== undefined) { sets.push("appRoles = ?"); vals.push(JSON.stringify(data.appRoles)); }
    for (const k of ["phone", "title", "department", "managerId", "joinedOn"] as const) {
      if (data[k] !== undefined) { sets.push(`${k} = ?`); vals.push(data[k]); }
    }
    if (data.bumpSession) sets.push("sessionVersion = sessionVersion + 1");
    if (sets.length) {
      sets.push("updatedAt = ?");
      vals.push(new Date().toISOString(), id);
      getDb().prepare(`UPDATE User SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
    }
    return user.findById(id);
  },

  setTotp(id: string, secret: string | null, enabled: boolean) {
    getDb().prepare("UPDATE User SET totpSecret = ?, totpEnabled = ?, updatedAt = ? WHERE id = ?").run(secret, enabled ? 1 : 0, new Date().toISOString(), id);
  },

  touchLogin(id: string) {
    getDb().prepare("UPDATE User SET lastLoginAt = ? WHERE id = ?").run(new Date().toISOString(), id);
  },

  delete(id: string) {
    getDb().prepare("DELETE FROM User WHERE id = ?").run(id);
  },
};

// --------------- Notes / attachments / tasks ---------------

export interface LeadNote { id: string; leadId: string; userId: string | null; userName: string | null; kind: "comment" | "system"; body: string; createdAt: string }
export interface LeadAttachment { id: string; leadId: string; userId: string | null; userName: string | null; filename: string; mime: string; size: number; createdAt: string }
export interface Task {
  id: string; leadId: string | null; leadName: string | null; title: string; dueAt: string | null; remindedAt?: string | null; done: number;
  assigneeId: string | null; assigneeName: string | null; createdBy: string | null; createdAt: string; completedAt: string | null;
}

export const leadNote = {
  list(leadId: string): LeadNote[] {
    return getDb().prepare(
      `SELECT n.*, u.name AS userName FROM LeadNote n LEFT JOIN User u ON u.id = n.userId
       WHERE n.leadId = ? ORDER BY n.createdAt DESC, n.rowid DESC`
    ).all(leadId) as LeadNote[];
  },
  findById(id: string) { return (getDb().prepare("SELECT * FROM LeadNote WHERE id = ?").get(id) as LeadNote | undefined) ?? null; },
  add(leadId: string, userId: string | null, body: string, kind: "comment" | "system" = "comment"): LeadNote {
    const id = createId();
    getDb().prepare("INSERT INTO LeadNote (id, leadId, userId, kind, body, createdAt) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, leadId, userId, kind, body, new Date().toISOString());
    // Any activity on the lead counts as an update (the list's "Last updated")
    getDb().prepare("UPDATE Lead SET updatedAt = ? WHERE id = ?").run(new Date().toISOString(), leadId);
    return getDb().prepare("SELECT n.*, u.name AS userName FROM LeadNote n LEFT JOIN User u ON u.id = n.userId WHERE n.id = ?").get(id) as LeadNote;
  },
  remove(id: string) { getDb().prepare("DELETE FROM LeadNote WHERE id = ?").run(id); },
};

export const leadAttachment = {
  list(leadId: string): LeadAttachment[] {
    return getDb().prepare(
      `SELECT a.*, u.name AS userName FROM LeadAttachment a LEFT JOIN User u ON u.id = a.userId
       WHERE a.leadId = ? ORDER BY a.createdAt DESC, a.rowid DESC`
    ).all(leadId) as LeadAttachment[];
  },
  findById(id: string) { return (getDb().prepare("SELECT * FROM LeadAttachment WHERE id = ?").get(id) as LeadAttachment | undefined) ?? null; },
  /** Saves the row and the file bytes. */
  add(leadId: string, userId: string | null, filename: string, mime: string, data: Buffer): LeadAttachment {
    const id = createId();
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, id), data);
    getDb().prepare("INSERT INTO LeadAttachment (id, leadId, userId, filename, mime, size, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, leadId, userId, filename, mime, data.length, new Date().toISOString());
    return getDb().prepare("SELECT a.*, u.name AS userName FROM LeadAttachment a LEFT JOIN User u ON u.id = a.userId WHERE a.id = ?").get(id) as LeadAttachment;
  },
  /** The file on disk. Ids are cuid2 strings; anything else (e.g. "../x" from a crafted import) never maps to a path. */
  filePath(id: string) { return path.join(UPLOAD_DIR, safeFileId(id)); },
  remove(id: string) {
    getDb().prepare("DELETE FROM LeadAttachment WHERE id = ?").run(id);
    try { fs.rmSync(path.join(UPLOAD_DIR, safeFileId(id)), { force: true }); } catch {}
  },
};

const TASK_SELECT = `SELECT t.*, l.name AS leadName, u.name AS assigneeName FROM Task t
  LEFT JOIN Lead l ON l.id = t.leadId LEFT JOIN User u ON u.id = t.assigneeId`;

export const task = {
  list(filter: { leadId?: string; assigneeId?: string; status?: "open" | "done" | "all" } = {}): Task[] {
    const where: string[] = [];
    const vals: unknown[] = [];
    if (filter.leadId) { where.push("t.leadId = ?"); vals.push(filter.leadId); }
    if (filter.assigneeId) { where.push("t.assigneeId = ?"); vals.push(filter.assigneeId); }
    if (filter.status === "open") where.push("t.done = 0");
    if (filter.status === "done") where.push("t.done = 1");
    // open first, then soonest due (no due date last), then newest
    return getDb().prepare(
      `${TASK_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY t.done ASC, t.dueAt IS NULL, t.dueAt ASC, t.createdAt DESC`
    ).all(...vals) as Task[];
  },
  findById(id: string) { return (getDb().prepare(`${TASK_SELECT} WHERE t.id = ?`).get(id) as Task | undefined) ?? null; },
  create(data: { leadId?: string | null; title: string; dueAt?: string | null; assigneeId?: string | null; createdBy?: string | null }): Task {
    const id = createId();
    getDb().prepare("INSERT INTO Task (id, leadId, title, dueAt, assigneeId, createdBy, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, data.leadId ?? null, data.title, data.dueAt ?? null, data.assigneeId ?? null, data.createdBy ?? null, new Date().toISOString());
    return task.findById(id)!;
  },
  update(id: string, data: { title?: string; dueAt?: string | null; done?: boolean; assigneeId?: string | null }): Task | null {
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (data.title !== undefined) { sets.push("title = ?"); vals.push(data.title); }
    if (data.dueAt !== undefined) { sets.push("dueAt = ?", "remindedAt = NULL"); vals.push(data.dueAt); }
    if (data.assigneeId !== undefined) { sets.push("assigneeId = ?"); vals.push(data.assigneeId); }
    if (data.done !== undefined) { sets.push("done = ?", "completedAt = ?"); vals.push(data.done ? 1 : 0, data.done ? new Date().toISOString() : null); }
    if (sets.length) getDb().prepare(`UPDATE Task SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    return task.findById(id);
  },
  remove(id: string) { getDb().prepare("DELETE FROM Task WHERE id = ?").run(id); },
  /** Open tasks whose due time has passed and that nobody has been told about yet. */
  dueUnreminded(nowIso: string): Task[] {
    return getDb().prepare(`${TASK_SELECT} WHERE t.done = 0 AND t.dueAt IS NOT NULL AND t.remindedAt IS NULL AND t.dueAt <= ?`).all(nowIso) as Task[];
  },
  markReminded(id: string) { getDb().prepare("UPDATE Task SET remindedAt = ? WHERE id = ?").run(new Date().toISOString(), id); },
};

export interface AppNotification { id: string; userId: string; kind: string; title: string; body: string; url: string | null; createdAt: string; readAt: string | null; count?: number; groupKey?: string | null }

export const notification = {
  /** With `group`, repeated events (e.g. several messages in one chat) fold into a single unread item with a count. */
  add(userId: string, n: { kind: string; title: string; body?: string; url?: string | null; group?: string }) {
    if (n.group) {
      const cur = getDb().prepare("SELECT id, count FROM Notification WHERE userId = ? AND groupKey = ? AND readAt IS NULL").get(userId, n.group) as { id: string; count: number } | undefined;
      if (cur) {
        const count = cur.count + 1;
        getDb().prepare("UPDATE Notification SET count = ?, title = ?, body = ?, url = ?, createdAt = ? WHERE id = ?")
          .run(count, n.title.slice(0, 200), `${count} new messages · ${n.body ?? ""}`.slice(0, 500), n.url ?? null, new Date().toISOString(), cur.id);
        return;
      }
    }
    getDb().prepare("INSERT INTO Notification (id, userId, kind, title, body, url, createdAt, groupKey) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(createId(), userId, n.kind, n.title.slice(0, 200), (n.body ?? "").slice(0, 500), n.url ?? null, new Date().toISOString(), n.group ?? null);
    // keep the list small: newest 100 per person
    getDb().prepare("DELETE FROM Notification WHERE userId = ? AND id NOT IN (SELECT id FROM Notification WHERE userId = ? ORDER BY createdAt DESC LIMIT 100)").run(userId, userId);
  },
  list(userId: string, limit = 30): AppNotification[] {
    return getDb().prepare("SELECT * FROM Notification WHERE userId = ? ORDER BY createdAt DESC, rowid DESC LIMIT ?").all(userId, limit) as AppNotification[];
  },
  unreadCount(userId: string): number {
    return (getDb().prepare("SELECT COUNT(*) AS c FROM Notification WHERE userId = ? AND readAt IS NULL").get(userId) as { c: number }).c;
  },
  /** Unread items per kind, e.g. { message: 3 } = three chats with new messages */
  unreadByKind(userId: string): Record<string, number> {
    const rows = getDb().prepare("SELECT kind, COUNT(*) AS c FROM Notification WHERE userId = ? AND readAt IS NULL GROUP BY kind").all(userId) as { kind: string; c: number }[];
    return Object.fromEntries(rows.map((r) => [r.kind, r.c]));
  },
  markGroupRead(userId: string, group: string) {
    getDb().prepare("UPDATE Notification SET readAt = ? WHERE userId = ? AND groupKey = ? AND readAt IS NULL").run(new Date().toISOString(), userId, group);
  },
  markRead(userId: string, id?: string) {
    const now = new Date().toISOString();
    if (id) getDb().prepare("UPDATE Notification SET readAt = ? WHERE userId = ? AND id = ? AND readAt IS NULL").run(now, userId, id);
    else getDb().prepare("UPDATE Notification SET readAt = ? WHERE userId = ? AND readAt IS NULL").run(now, userId);
  },
};

// --------------- Meta Instant Form leads (dedupe) ---------------

export const metaLead = {
  /** Reserve a leadgen id. False means we already have it (Meta retries webhooks). */
  claim(leadgenId: string, revive = false): boolean {
    const d = getDb();
    // A lead that was deleted in the CRM stays "seen" (so automatic syncs don't bring it back), unless the admin asks to fetch it again
    if (revive) d.prepare("DELETE FROM MetaLead WHERE leadgenId = ? AND leadId IS NOT NULL AND leadId NOT IN (SELECT id FROM Lead)").run(leadgenId);
    return d.prepare("INSERT OR IGNORE INTO MetaLead (leadgenId, createdAt) VALUES (?, ?)").run(leadgenId, new Date().toISOString()).changes > 0;
  },
  link(leadgenId: string, leadId: string) { getDb().prepare("UPDATE MetaLead SET leadId = ? WHERE leadgenId = ?").run(leadId, leadgenId); },
  /** Give an already-imported lead the time Meta says it was created. True if it changed. */
  fixDate(leadgenId: string, createdAt: string): boolean {
    const d = getDb();
    const m = d.prepare("SELECT leadId FROM MetaLead WHERE leadgenId = ?").get(leadgenId) as { leadId: string | null } | undefined;
    if (!m?.leadId) return false;
    const l = d.prepare("SELECT createdAt FROM Lead WHERE id = ?").get(m.leadId) as { createdAt: string } | undefined;
    const t = Date.parse(createdAt);
    if (!l || Number.isNaN(t) || Math.abs(Date.parse(l.createdAt) - t) < 5 * 60 * 1000) return false;
    d.prepare("UPDATE Lead SET createdAt = ? WHERE id = ?").run(new Date(t).toISOString(), m.leadId);
    return true;
  },
  /** Let a failed fetch be retried when Meta re-sends it. */
  release(leadgenId: string) { getDb().prepare("DELETE FROM MetaLead WHERE leadgenId = ? AND leadId IS NULL").run(leadgenId); },
};

// --------------- Automations ---------------

export type AutomationTrigger = "new_lead" | "stage_changed" | "lead_idle" | "task_overdue" | "lead_replied" | "followup_due" | "lead_unassigned" | "no_response";
export interface Automation {
  id: string; name: string; enabled: boolean; trigger: AutomationTrigger;
  config: Record<string, unknown>; actions: Record<string, unknown>[];
  since: string; runCount: number; lastRunAt: string | null; createdAt: string; updatedAt: string;
}
export type AutomationRetryStatus = "running" | "sent" | "failed" | "uncertain";
export type AutomationLogRow = {
  id: string; automationId: string; eventKey: string; leadId: string | null; status: string; message: string | null; createdAt: string;
  retryStatus: AutomationRetryStatus | null; retryMessage: string | null; retriedAt: string | null;
};
type AutomationRow = Omit<Automation, "enabled" | "config" | "actions"> & { enabled: number; config: string; actions: string };
const toAutomation = (r: AutomationRow): Automation => {
  const parse = <T,>(v: string, d: T): T => { try { return JSON.parse(v) as T; } catch { return d; } };
  return { ...r, enabled: !!r.enabled, config: parse(r.config, {}), actions: parse(r.actions, []) };
};

export const automation = {
  list(): Automation[] {
    return (getDb().prepare("SELECT * FROM Automation ORDER BY createdAt ASC").all() as AutomationRow[]).map(toAutomation);
  },
  findById(id: string): Automation | null {
    const r = getDb().prepare("SELECT * FROM Automation WHERE id = ?").get(id) as AutomationRow | undefined;
    return r ? toAutomation(r) : null;
  },
  create(data: { name: string; trigger: AutomationTrigger; config: object; actions: object[]; enabled?: boolean; createdBy?: string | null }): Automation {
    const id = createId(), now = new Date().toISOString();
    getDb().prepare("INSERT INTO Automation (id, name, enabled, trigger, config, actions, since, createdBy, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, data.name, data.enabled === false ? 0 : 1, data.trigger, JSON.stringify(data.config), JSON.stringify(data.actions), now, data.createdBy ?? null, now, now);
    return automation.findById(id)!;
  },
  /** Turning an automation on (or editing its trigger) restarts its clock so it never acts on old events. */
  update(id: string, data: { name?: string; enabled?: boolean; trigger?: AutomationTrigger; config?: object; actions?: object[] }): Automation | null {
    const cur = automation.findById(id);
    if (!cur) return null;
    const now = new Date().toISOString();
    const restart = (data.enabled === true && !cur.enabled) || data.trigger !== undefined || data.config !== undefined;
    getDb().prepare("UPDATE Automation SET name=?, enabled=?, trigger=?, config=?, actions=?, since=?, updatedAt=? WHERE id=?").run(
      data.name ?? cur.name, (data.enabled ?? cur.enabled) ? 1 : 0, data.trigger ?? cur.trigger,
      JSON.stringify(data.config ?? cur.config), JSON.stringify(data.actions ?? cur.actions),
      restart ? now : cur.since, now, id);
    return automation.findById(id);
  },
  delete(id: string) { getDb().prepare("DELETE FROM Automation WHERE id = ?").run(id); },
  /** Claim an event exactly once. Returns the log id, or null if this automation already handled it. */
  claim(automationId: string, eventKey: string, leadId: string | null): string | null {
    const id = createId();
    const r = getDb().prepare("INSERT OR IGNORE INTO AutomationLog (id, automationId, eventKey, leadId, status, createdAt) VALUES (?,?,?,?,'running',?)")
      .run(id, automationId, eventKey, leadId, new Date().toISOString());
    return r.changes ? id : null;
  },
  /** The event didn't pass the automation's "Only when…" filters: remember it (so it isn't looked at again) without logging a run. */
  noMatch(logId: string) { getDb().prepare("UPDATE AutomationLog SET status='nomatch' WHERE id=?").run(logId); },
  finish(logId: string, automationId: string, status: "ok" | "failed" | "skipped", message: string) {
    const now = new Date().toISOString();
    getDb().prepare("UPDATE AutomationLog SET status=?, message=? WHERE id=?").run(status, message.slice(0, 500), logId);
    getDb().prepare("UPDATE Automation SET runCount = runCount + 1, lastRunAt = ? WHERE id = ?").run(now, automationId);
  },
  recentRunsForLead(leadId: string, sinceIso: string): number {
    return (getDb().prepare("SELECT COUNT(*) n FROM AutomationLog WHERE leadId = ? AND createdAt > ? AND status != 'nomatch'").get(leadId, sinceIso) as { n: number }).n;
  },
  findLog(id: string): AutomationLogRow | null {
    return (getDb().prepare("SELECT * FROM AutomationLog WHERE id = ?").get(id) as AutomationLogRow | undefined) ?? null;
  },
  startRetry(id: string): boolean {
    return getDb().prepare(`
      UPDATE AutomationLog SET retryStatus = 'running', retryMessage = NULL, retriedAt = ?
      WHERE id = ? AND status = 'failed' AND (retryStatus IS NULL OR retryStatus = 'failed')
    `).run(new Date().toISOString(), id).changes > 0;
  },
  finishRetry(id: string, status: Exclude<AutomationRetryStatus, "running">, message: string) {
    getDb().prepare("UPDATE AutomationLog SET retryStatus = ?, retryMessage = ? WHERE id = ? AND retryStatus = 'running'")
      .run(status, message.slice(0, 500), id);
  },
  logs(limit = 60): (AutomationLogRow & { automationName: string; leadName: string | null; hasPhone: number })[] {
    return getDb().prepare(
      `SELECT g.*, a.name AS automationName, l.name AS leadName, (l.phone IS NOT NULL AND l.phone <> '' AND l.isDemo = 0) AS hasPhone
       FROM AutomationLog g JOIN Automation a ON a.id = g.automationId LEFT JOIN Lead l ON l.id = g.leadId
       WHERE g.status != 'nomatch'
       ORDER BY g.createdAt DESC LIMIT ?`).all(limit) as never;
  },
  /** Old log rows are pruned so the table can't grow forever. */
  prune() { getDb().prepare("DELETE FROM AutomationLog WHERE createdAt < ?").run(new Date(Date.now() - 90 * 864e5).toISOString()); },
};

export const auditLog = {
  add(userId: string | null, action: string, detail?: string) {
    getDb().prepare("INSERT INTO AuditLog (id, userId, action, detail, createdAt) VALUES (?, ?, ?, ?, ?)")
      .run(createId(), userId, action, detail?.slice(0, 500) ?? null, new Date().toISOString());
  },
  forUser(userId: string, limit = 30): { id: string; action: string; detail: string | null; createdAt: string }[] {
    return getDb().prepare("SELECT id, action, detail, createdAt FROM AuditLog WHERE userId = ? ORDER BY createdAt DESC, rowid DESC LIMIT ?").all(userId, limit) as never;
  },
  list(limit = 200): { id: string; userId: string | null; userName: string | null; action: string; detail: string | null; createdAt: string }[] {
    return getDb().prepare(
      `SELECT a.*, u.name AS userName FROM AuditLog a LEFT JOIN User u ON u.id = a.userId ORDER BY a.createdAt DESC, a.rowid DESC LIMIT ?`).all(limit) as never;
  },
  prune() { getDb().prepare("DELETE FROM AuditLog WHERE createdAt < ?").run(new Date(Date.now() - 365 * 864e5).toISOString()); },
};

export interface TemplateRow { id: string; name: string; channel: "any" | "whatsapp" | "email"; subject: string | null; body: string; createdAt: string }
export const template = {
  list(): TemplateRow[] { return getDb().prepare("SELECT * FROM Template ORDER BY name COLLATE NOCASE").all() as TemplateRow[]; },
  save(data: { id?: string; name: string; channel: string; subject?: string | null; body: string }): TemplateRow {
    const d = getDb();
    const id = data.id ?? createId();
    if (data.id && d.prepare("SELECT 1 FROM Template WHERE id = ?").get(id)) {
      d.prepare("UPDATE Template SET name = ?, channel = ?, subject = ?, body = ? WHERE id = ?").run(data.name, data.channel, data.subject ?? null, data.body, id);
    } else {
      d.prepare("INSERT INTO Template (id, name, channel, subject, body, createdAt) VALUES (?, ?, ?, ?, ?, ?)").run(id, data.name, data.channel, data.subject ?? null, data.body, new Date().toISOString());
    }
    return d.prepare("SELECT * FROM Template WHERE id = ?").get(id) as TemplateRow;
  },
  remove(id: string) { getDb().prepare("DELETE FROM Template WHERE id = ?").run(id); },
};

/** Website submissions already received, so a sender's retry doesn't create the lead again. */
export const inboundReceipt = {
  /** The lead this submission went to; null when it's new, or its lead has been deleted since. */
  leadId(hash: string): string | null {
    return (getDb().prepare("SELECT r.leadId FROM InboundReceipt r JOIN Lead l ON l.id = r.leadId WHERE r.hash = ?").get(hash) as { leadId: string } | undefined)?.leadId ?? null;
  },
  /** Kept for 90 days, as long as the WordPress plugins keep a submission they can send again. */
  add(hash: string, leadId: string) {
    const d = getDb();
    d.prepare("INSERT OR REPLACE INTO InboundReceipt (hash, leadId, createdAt) VALUES (?, ?, ?)").run(hash, leadId, new Date().toISOString());
    d.prepare("DELETE FROM InboundReceipt WHERE createdAt < ?").run(new Date(Date.now() - 90 * 864e5).toISOString());
  },
};

/** Read-only SQL for reports (dashboard). */
export function query<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  return getDb().prepare(sql).all(...params) as T[];
}

export { getDb, DB_PATH };

export const db = { auditLog, inboundReceipt, template, query, metaLead, automation, notification, leadNote, leadAttachment, task, stage, lead, contact, company, activity, conversation, message, pushSubscription, settings, user, conversionEvent, customField };
export default db;
