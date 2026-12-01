/**
 * Move everything from a DBS EasyCRM install into this suite: team, pipeline, leads and their
 * history, contacts, companies, templates, automations, WhatsApp chats and integration settings.
 *
 * Works from the CRM's own backup file (Settings → Backups → download). Merges, never deletes:
 * people are matched by email, companies by name, contacts by phone/email, WhatsApp chats by
 * number and custom fields by key, and every other record by its id, so running it twice adds
 * nothing twice. Lead attachments are files beside the CRM database; copy them separately.
 */
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import db, { DB_PATH, UPLOAD_DIR, getDb } from "@/lib/db";
import { LICENCE_KEY, readLicence } from "@/lib/licence";
import { parseEnabled } from "@/lib/modules";
import { listInvoices } from "@/lib/invoice-db";

/** Copy order: anything a row points at comes first. */
const TABLES = [
  "User", "Stage", "CustomField", "Company", "Contact", "Lead", "LeadNote", "LeadAttachment", "Activity", "Task",
  "Template", "Automation", "AutomationLog", "Conversation", "Message", "MetaLead", "ConversionEvent",
  "Invoice", "InvoiceItem", "InvoicePayment", "AuditLog",
] as const;
/** Device- and domain-specific: not worth moving (people re-enable push on the new address). */
const SKIP = new Set(["Notification", "PushSubscription", "Settings"]);
/** Settings that belong to this suite's own apps, never taken from the CRM. */
const KEEP_OURS = /^(ac\.|inv\.|gst\.|projects\.|game\.|licence\.|modules\.enabled$)/;
/** Kept only when this suite already has its own value (a fresh suite takes the client's brand name). */
const KEEP_IF_SET = new Set(["brand.name"]);

export const IMPORT_DIR = path.join(path.dirname(DB_PATH), "imports");
const NAME = /^crm-import-[a-z0-9]{8,32}\.db$/;

export type TableCount = { table: string; label: string; total: number };
export type Inspection = {
  file: string; size: number; tables: TableCount[];
  users: { email: string; name: string; role: string; exists: boolean }[];
  settings: { key: string; label: string; willChange: boolean }[];
  attachments: { total: number; missing: number };
};
export type ImportResult = { tables: { table: string; label: string; added: number; matched: number; skipped: number }[]; settings: number; newUsers: string[]; warnings: string[] };

const LABEL: Record<string, string> = {
  User: "Team members", Stage: "Pipeline stages", CustomField: "Custom fields", Company: "Companies", Contact: "Contacts", Lead: "Leads",
  LeadNote: "Lead notes", LeadAttachment: "Lead attachments", Activity: "Activity history", Task: "Follow-ups / tasks", Template: "Message templates",
  Automation: "Automations", AutomationLog: "Automation history", Conversation: "WhatsApp chats", Message: "WhatsApp messages",
  MetaLead: "Meta lead-form entries", ConversionEvent: "Conversion events", Invoice: "Invoices and quotes", InvoiceItem: "Invoice lines",
  InvoicePayment: "Invoice payments", AuditLog: "Audit log",
};

/** What a setting is, in words, so the person can see what will change. */
function settingLabel(k: string) {
  const map: [RegExp, string][] = [
    [/^wa\./, "WhatsApp"], [/^meta\./, "Meta (Facebook/Instagram)"], [/^google/i, "Google Ads"], [/^(smtp|mail|email)\./, "Email sending"],
    [/^inbound\./, "Website forms"], [/^(assign|fieldrules|board)\./, "Lead rules and board"], [/^(logo|brand)\./, "Branding"], [/^sound\./, "Notification sound"],
  ];
  return `${map.find(([re]) => re.test(k))?.[1] ?? "Other"}: ${k}`;
}

const cols = (d: Database.Database, t: string) => d.prepare(`PRAGMA table_info("${t}")`).all() as { name: string; type: string; notnull: number; dflt_value: string | null; pk: number }[];
const hasTable = (d: Database.Database, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(t);
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(-10);

function openSource(file: string) {
  const src = new Database(file, { readonly: true, fileMustExist: true });
  try {
    if (!hasTable(src, "Lead") || !hasTable(src, "User") || !hasTable(src, "Stage")) throw new Error("This isn't a DBS CRM backup (no leads, team or pipeline in it).");
    src.prepare("SELECT COUNT(*) FROM Lead").get();
  } catch (e) { src.close(); throw e; }
  return src;
}

/** Save an uploaded backup where the import can read it. */
export function stash(buf: Buffer): string {
  if (buf.subarray(0, 16).toString("latin1") !== "SQLite format 3\u0000") throw new Error("That file isn't a CRM backup. Download it from the CRM: Settings → Backups.");
  fs.mkdirSync(IMPORT_DIR, { recursive: true });
  const name = `crm-import-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.db`;
  fs.writeFileSync(path.join(IMPORT_DIR, name), buf);
  // Old uploads are only needed until they're imported
  for (const f of fs.readdirSync(IMPORT_DIR)) {
    const p = path.join(IMPORT_DIR, f);
    try { if (f !== name && Date.now() - fs.statSync(p).mtimeMs > 2 * 864e5) fs.rmSync(p, { force: true }); } catch { /* ignore */ }
  }
  return name;
}
export function stashPath(name: string): string | null {
  return NAME.test(name) && fs.existsSync(path.join(IMPORT_DIR, name)) ? path.join(IMPORT_DIR, name) : null;
}

/** What's in the backup and what importing it would change. Changes nothing. */
export function inspect(name: string): Inspection {
  const file = stashPath(name);
  if (!file) throw new Error("Upload the backup again");
  const src = openSource(file);
  try {
    const dst = getDb();
    const tables = TABLES.filter((t) => hasTable(src, t) && t !== "AuditLog").map((t) => ({ table: t, label: LABEL[t], total: (src.prepare(`SELECT COUNT(*) n FROM "${t}"`).get() as { n: number }).n }));
    const users = (src.prepare("SELECT email, name, role FROM User ORDER BY createdAt").all() as { email: string; name: string; role: string }[])
      .map((u) => ({ ...u, exists: !!dst.prepare("SELECT 1 FROM User WHERE LOWER(email) = LOWER(?)").get(u.email) }));
    const ours = new Map((dst.prepare("SELECT key, value FROM Settings").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
    const settings = hasTable(src, "Settings") ? (src.prepare("SELECT key, value FROM Settings ORDER BY key").all() as { key: string; value: string }[])
      .filter((r) => !KEEP_OURS.test(r.key) && !(KEEP_IF_SET.has(r.key) && ours.get(r.key)) && r.value !== "" && r.value !== null)
      .map((r) => ({ key: r.key, label: settingLabel(r.key), willChange: ours.get(r.key) !== r.value })) : [];
    const att = hasTable(src, "LeadAttachment") ? (src.prepare("SELECT id FROM LeadAttachment").all() as { id: string }[]) : [];
    return { file: name, size: fs.statSync(file).size, tables, users, settings, attachments: { total: att.length, missing: att.filter((a) => !fs.existsSync(path.join(UPLOAD_DIR, a.id))).length } };
  } finally { src.close(); }
}

/** Do the import. */
export function runImport(name: string): ImportResult {
  const file = stashPath(name);
  if (!file) throw new Error("Upload the backup again");
  const src = openSource(file);
  const dst = getDb();
  // Tables of the other apps are made when first used; make sure the invoice ones exist if needed
  if (hasTable(src, "Invoice") && !hasTable(dst, "Invoice")) listInvoices({ type: "invoice" });
  phoneIndex = null;
  const map = new Map<string, string>(); // their id → our id, where the record already existed here under another id
  const out: ImportResult = { tables: [], settings: 0, newUsers: [], warnings: [] };
  const remap = (v: unknown): unknown => {
    if (typeof v !== "string" || !map.size) return v;
    if (map.has(v)) return map.get(v);
    if ((v.startsWith("{") || v.startsWith("[")) && v.length < 200_000) { let s = v; for (const [a, b] of map) if (s.includes(a)) s = s.split(a).join(b); return s; }
    return v;
  };

  try {
    dst.transaction(() => {
      for (const t of TABLES) {
        if (!hasTable(src, t) || !hasTable(dst, t) || SKIP.has(t)) continue;
        const sc = cols(src, t), dc = cols(dst, t);
        const use = sc.map((c) => c.name).filter((c) => dc.some((d) => d.name === c));
        // Required columns here that the CRM doesn't have: give them a neutral value
        const fill = dc.filter((d) => d.notnull && d.dflt_value === null && !d.pk && !use.includes(d.name));
        const allCols = [...use, ...fill.map((f) => f.name)];
        const ins = dst.prepare(`INSERT OR IGNORE INTO "${t}" (${allCols.map((c) => `"${c}"`).join(",")}) VALUES (${allCols.map(() => "?").join(",")})`);
        const stat = { table: t, label: LABEL[t], added: 0, matched: 0, skipped: 0 };
        for (const row of src.prepare(`SELECT * FROM "${t}"`).iterate() as Iterable<Record<string, unknown>>) {
          const id = row.id as string | undefined;
          // Ids become file names for attachments and media: refuse anything that isn't a plain id
          if (id !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(String(id))) { stat.skipped++; continue; }
          // Already here under another id? Point everything at ours.
          const existing = matchExisting(dst, t, row);
          if (existing) {
            if (id && existing !== id) map.set(id, existing);
            if (t === "Stage") dst.prepare("UPDATE Stage SET name = ?, color = ?, position = ? WHERE id = ?").run(row.name, row.color, row.position, existing);
            stat.matched++; continue;
          }
          const vals = use.map((c) => remap(row[c]));
          for (const f of fill) vals.push(/int|real|num/i.test(f.type) ? 0 : f.name.endsWith("At") ? new Date().toISOString() : "");
          const r = ins.run(...vals);
          if (r.changes) {
            stat.added++;
            if (t === "User") {
              // New teammates get the CRM; an admin decides about the other apps
              if (dc.some((d) => d.name === "apps") && row.role !== "admin") dst.prepare("UPDATE User SET apps = ? WHERE id = ?").run(JSON.stringify(["crm"]), id);
              out.newUsers.push(String(row.email));
            }
          } else stat.skipped++;
        }
        if (stat.added || stat.matched || stat.skipped) out.tables.push(stat);
      }

      // Integration and CRM settings: theirs win, except the suite's own apps' settings
      if (hasTable(src, "Settings")) {
        const set = dst.prepare("INSERT INTO Settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
        for (const r of src.prepare("SELECT key, value FROM Settings").all() as { key: string; value: string }[]) {
          if (r.value === null || r.value === "") continue;
          if (r.key === "modules.enabled") {
            // Keep everything switched on here, plus whatever the CRM had on
            const ours = (dst.prepare("SELECT value FROM Settings WHERE key = 'modules.enabled'").get() as { value: string } | undefined)?.value;
            const merged = [...new Set([...parseEnabled(ours), ...parseEnabled(r.value)])];
            set.run("modules.enabled", JSON.stringify(merged));
            continue;
          }
          if (KEEP_OURS.test(r.key)) continue;
          if (KEEP_IF_SET.has(r.key) && (dst.prepare("SELECT value FROM Settings WHERE key = ?").get(r.key) as { value: string } | undefined)?.value) continue;
          set.run(r.key, String(remap(r.value))); out.settings++;
        }
      }
    })();
  } finally { src.close(); }

  const att = out.tables.find((x) => x.table === "LeadAttachment");
  if (att) {
    const missing = (dst.prepare("SELECT id FROM LeadAttachment").all() as { id: string }[]).filter((a) => !fs.existsSync(path.join(UPLOAD_DIR, a.id))).length;
    if (missing) out.warnings.push(`${missing} attachment file${missing === 1 ? " is" : "s are"} not on this server yet. Copy the CRM's uploads folder (see the steps on this page).`);
  }
  if (out.newUsers.length) out.warnings.push(`${out.newUsers.length} new team member${out.newUsers.length === 1 ? "" : "s"} can sign in with their CRM password. They can open the CRM only; give them other apps in Team.`);
  return out;
}

/** Contacts here by the last 10 digits of their phone (built once per import). */
let phoneIndex: Map<string, string> | null = null;

/** The record already here that this CRM row is, if any. */
function matchExisting(dst: Database.Database, t: string, row: Record<string, unknown>): string | null {
  const id = row.id as string | undefined;
  const one = (sql: string, ...a: unknown[]) => (dst.prepare(sql).get(...a) as { id: string } | undefined)?.id ?? null;
  if (id && one(`SELECT id FROM "${t}" WHERE id = ?`, id)) return id;
  switch (t) {
    case "User": return row.email ? one("SELECT id FROM User WHERE LOWER(email) = LOWER(?)", row.email) : null;
    case "Company": return row.name ? one("SELECT id FROM Company WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))", row.name) : null;
    case "Contact": {
      if (row.email) { const x = one("SELECT id FROM Contact WHERE LOWER(email) = LOWER(?)", row.email); if (x) return x; }
      const p = digits(row.phone);
      if (p.length !== 10) return null;
      if (!phoneIndex) { phoneIndex = new Map(); for (const c of dst.prepare("SELECT id, phone FROM Contact WHERE phone IS NOT NULL").all() as { id: string; phone: string }[]) { const k = digits(c.phone); if (k.length === 10 && !phoneIndex.has(k)) phoneIndex.set(k, c.id); } }
      return phoneIndex.get(p) ?? null;
    }
    case "Conversation": return row.waId ? one("SELECT id FROM Conversation WHERE waId = ?", row.waId) : null;
    case "CustomField": return row.key ? one("SELECT id FROM CustomField WHERE key = ?", row.key) : null;
    case "Message": return row.waMessageId ? one("SELECT id FROM Message WHERE waMessageId = ?", row.waMessageId) : null;
    default: return null;
  }
}

/**
 * Moving a whole CRM install onto the suite (scripts/move-from-crm.sh): the script copies the CRM's
 * database to imports/crm-import-onstartup.db and, optionally, imports/onstartup-apps.json (["crm"]) and
 * imports/onstartup-licence.txt (the client's licence key, saved so its apps unlock once it's checked).
 * On the next start the suite imports it once, switches on just those apps, and leaves a result file.
 */
export function importOnStartup(): void {
  const name = "crm-import-onstartup.db";
  const file = path.join(IMPORT_DIR, name);
  if (!fs.existsSync(file)) return;
  const resultFile = path.join(IMPORT_DIR, "onstartup-result.json");
  try {
    const r = runImport(name);
    const appsFile = path.join(IMPORT_DIR, "onstartup-apps.json");
    const licenceFile = path.join(IMPORT_DIR, "onstartup-licence.txt");
    let apps: string[] = [];
    if (fs.existsSync(appsFile)) {
      const list = JSON.parse(fs.readFileSync(appsFile, "utf8"));
      if (Array.isArray(list)) apps = list.map(String);
      fs.rmSync(appsFile, { force: true });
    }
    let licence: string | null = null;
    if (fs.existsSync(licenceFile)) {
      const key = fs.readFileSync(licenceFile, "utf8").trim().replace(/\s+/g, "");
      fs.rmSync(licenceFile, { force: true });
      const checked = readLicence(key);
      if (checked.ok) {
        db.settings.set(LICENCE_KEY, key);
        apps = [...new Set([...apps, ...checked.licence.apps])];
        licence = `${checked.licence.client}: ${checked.licence.apps.join(", ")}`;
      } else licence = `not saved: ${checked.error}`;
    }
    if (apps.length) getDb().prepare("INSERT INTO Settings (key, value) VALUES ('modules.enabled', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(apps));
    if (licence) r.warnings.push(`Licence ${licence}`);
    fs.writeFileSync(resultFile, JSON.stringify({ ok: true, at: new Date().toISOString(), ...r }, null, 2));
    console.log(`[move-from-crm] imported: ${r.tables.map((t) => `${t.label} ${t.added}`).join(", ")}`);
  } catch (e) {
    fs.writeFileSync(resultFile, JSON.stringify({ ok: false, at: new Date().toISOString(), error: e instanceof Error ? e.message : String(e) }, null, 2));
    console.error("[move-from-crm] import failed:", e);
  } finally {
    // Never import twice; keep the copy for reference
    try { fs.renameSync(file, path.join(IMPORT_DIR, `crm-moved-${Date.now()}.db.done`)); } catch { /* ignore */ }
    for (const x of ["-wal", "-shm"]) fs.rmSync(file + x, { force: true });
  }
}
