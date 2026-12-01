import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { customDateBounds, matchesPipelineDate, pipelineDateBounds } from "../lib/pipeline-date-range";
import { presetAutomationValues, WA_TEMPLATE_PRESETS } from "../lib/wa-template-presets";
import { parseInvoiceRecipients } from "../lib/invoice-recipients";
import { cleanConditions, describeConds, leadMatches } from "../lib/automation-fields";
import { okSaveTarget, parseFlow } from "../lib/wa-flow-rules";

// Isolated database for these tests (must be set before lib/db is imported)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-test-"));
process.env.DB_PATH = path.join(dir, "test.db");

/* eslint-disable @typescript-eslint/no-explicit-any */
let parseCsv: any, toCsv: any, csvCell: any, newSecret: any, totpAt: any, verifyTotp: any, canSeeLead: any, canSeeTask: any, db: any, createBackup: any, listBackups: any;
before(async () => {
  ({ parseCsv, toCsv, csvCell } = await import("../lib/csv"));
  ({ newSecret, totpAt, verifyTotp } = await import("../lib/totp"));
  ({ canSeeLead, canSeeTask } = await import("../lib/access"));
  db = (await import("../lib/db")).default;
  ({ createBackup, listBackups } = await import("../lib/backup"));
});

test("csv: quotes, commas, newlines, BOM and semicolons", () => {
  assert.deepEqual(parseCsv('﻿name,note\r\n"Doe, Jane","line1\nline2"\r\nBob,"say ""hi"""'), [["name", "note"], ["Doe, Jane", "line1\nline2"], ["Bob", 'say "hi"']]);
  assert.deepEqual(parseCsv("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
});

test("csv: export neutralises spreadsheet formulas but keeps phone numbers", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell("+91 98765 43210"), "+91 98765 43210");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.ok(toCsv([["a"]]).startsWith("﻿"));
});

test("totp: matches RFC 6238 vector and blocks replay", () => {
  // RFC 6238 test secret "12345678901234567890" in base32
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totpAt(secret, Math.floor(59 / 30)), "287082");
  const s = newSecret();
  const now = Date.now();
  const code = totpAt(s, Math.floor(now / 30000));
  assert.equal(verifyTotp("u1", s, code, now), true);
  assert.equal(verifyTotp("u1", s, code, now), false, "same code can't be used twice");
  assert.equal(verifyTotp("u2", s, "000000", now), false);
});

test("access: members only see their own leads and tasks", () => {
  const admin = { id: "a", role: "admin" }, me = { id: "m", role: "user" };
  assert.equal(canSeeLead(admin, { assignedTo: null }), true);
  assert.equal(canSeeLead(me, { assignedTo: "m" }), true);
  assert.equal(canSeeLead(me, { assignedTo: "x" }), false);
  assert.equal(canSeeLead(me, { assignedTo: null }), false, "unassigned leads are hidden from members");
  assert.equal(canSeeTask(me, { leadId: null, assigneeId: "m" }), true);
  assert.equal(canSeeTask(me, { leadId: null, assigneeId: "x", createdBy: "x" }), false);
});

test("leads: duplicates, merge, reassign", () => {
  const stage = db.stage.first()!;
  const a = db.lead.create({ name: "Asha", phone: "+91 98765 43210", email: "asha@example.com", stageId: stage.id });
  const b = db.lead.create({ name: "Asha K", phone: "098765-43210", stageId: stage.id, company: "Acme" });
  assert.equal(db.lead.findDuplicates("9876543210", null, a.id).length, 1);
  assert.equal(db.lead.findDuplicates(null, "ASHA@example.com").length, 1);
  assert.equal(db.lead.findDuplicates("12345", null).length, 0, "short numbers never match");
  db.leadNote.add(b.id, null, "hello", "comment");
  db.lead.merge(a.id, b.id);
  assert.equal(db.lead.findById(b.id), null);
  assert.equal(db.lead.findById(a.id)?.company, "Acme", "blank fields are filled from the merged lead");
  assert.ok(db.leadNote.list(a.id).some((n: { body: string }) => n.body === "hello"));
  db.lead.update(a.id, { assignedTo: "u-old" });
  assert.equal(db.lead.reassignAll("u-old", "u-new"), 1);
  assert.equal(db.lead.findById(a.id)?.assignedTo, "u-new");
});

test("backup: creates a restorable copy", async () => {
  const b = await createBackup();
  assert.ok(listBackups().some((x: { name: string }) => x.name === b.name));
  const Database = (await import("better-sqlite3")).default;
  const copy = new Database(path.join(dir, "backups", b.name), { readonly: true });
  assert.ok((copy.prepare("SELECT COUNT(*) AS n FROM Lead").get() as { n: number }).n >= 1);
  copy.close();
});

test("invoice email accepts distinct To, Cc and Bcc recipients", () => {
  assert.deepEqual(parseInvoiceRecipients({
    to: "billing@example.com, office@example.com",
    cc: "BILLING@example.com; manager@example.com\n",
    bcc: "records@example.com",
  }), { recipients: { to: ["billing@example.com", "office@example.com"], cc: ["manager@example.com"], bcc: ["records@example.com"] } });
  assert.deepEqual(parseInvoiceRecipients({ bcc: "records@example.com" }), { recipients: { to: [], cc: [], bcc: ["records@example.com"] } });
});

test("invoice email rejects invalid addresses and too many recipients before sending", () => {
  assert.match(parseInvoiceRecipients({ to: "a@example.com.b@example.com" }).error ?? "", /valid email/);
  assert.match(parseInvoiceRecipients({ to: "ok@example.com", bcc: "Bcc: hidden@example.com" }).error ?? "", /valid email/);
  assert.match(parseInvoiceRecipients({ to: Array.from({ length: 11 }, (_, i) => `a${i}@example.com`).join(",") }).error ?? "", /10 recipients/);
});

test("WhatsApp presets have sequential placeholders, examples and scoped automation mappings", () => {
  for (const item of WA_TEMPLATE_PRESETS) {
    const positions = [...item.body.matchAll(/\{\{(\d+)\}\}/g)].map(match => Number(match[1]));
    assert.deepEqual(positions, item.variables.map((_, index) => index + 1));
    assert.ok(item.variables.every(variable => variable.example && variable.value));
    const approved = { name: item.name, body: item.body, language: "en", status: "APPROVED", vars: positions.length };
    assert.deepEqual(presetAutomationValues(approved, item.scope), item.variables.map(variable => variable.value));
    assert.equal(presetAutomationValues({ ...approved, status: "PENDING" }, item.scope), null);
    assert.equal(presetAutomationValues({ ...approved, body: "Changed " + item.body }, item.scope), null);
    assert.equal(presetAutomationValues(approved, item.scope === "crm" ? "invoice" : "crm"), null);
  }
});

test("custom pipeline dates include both local calendar days", () => {
  const start = new Date(2026, 9, 31).getTime();
  const nextDay = new Date(2026, 10, 2).getTime();
  const bounds = customDateBounds({ from: "2026-10-31", to: "2026-11-01" });
  assert.deepEqual(bounds, { from: start, until: nextDay });
  assert.equal(matchesPipelineDate(new Date(start - 1).toISOString(), bounds), false);
  assert.equal(matchesPipelineDate(new Date(start).toISOString(), bounds), true);
  assert.equal(matchesPipelineDate(new Date(nextDay - 1).toISOString(), bounds), true);
  assert.equal(matchesPipelineDate(new Date(nextDay).toISOString(), bounds), false);
  assert.equal(matchesPipelineDate("invalid", bounds), false);
  assert.deepEqual(customDateBounds({ from: "2026-11-01", to: "2026-11-01" }), {
    from: new Date(2026, 10, 1).getTime(), until: nextDay,
  });
});

test("pipeline dates reject incomplete or invalid ranges and keep preset cutoffs", () => {
  assert.equal(customDateBounds({ from: "", to: "2026-11-23" }), null);
  assert.equal(customDateBounds({ from: "2026-11-24", to: "2026-11-23" }), null);
  assert.equal(customDateBounds({ from: "2025-02-29", to: "2025-03-01" }), null);
  assert.ok(customDateBounds({ from: "2024-02-29", to: "2024-02-29" }));
  const now = new Date(2026, 10, 23, 14);
  assert.deepEqual(pipelineDateBounds("today", undefined, now), { from: new Date(2026, 10, 23).getTime() });
  assert.deepEqual(pipelineDateBounds("7d", undefined, now), { from: now.getTime() - 7 * 86_400_000 });
  assert.equal(pipelineDateBounds("all"), null);
});

test("automation filters: And binds first, Or starts a new group", () => {
  const conds = cleanConditions([
    { field: "notes", op: "contains", value: "white labelling" },
    { field: "notes", op: "not_contains", value: "wedding" },
    { field: "city", op: "is", value: "Pune", join: "or" },
  ])!;
  assert.equal(conds[0].join, undefined);
  assert.equal(conds[2].join, "or");
  assert.equal(leadMatches({ notes: "White Labelling", city: "" }, conds), true);
  assert.equal(leadMatches({ notes: "White labelling, wedding", city: "" }, conds), false);
  assert.equal(leadMatches({ notes: "Wedding", city: "pune" }, conds), true);
  assert.equal(leadMatches({ notes: "", city: "" }, conds), false);
  assert.equal(leadMatches({}, []), true);
  // A leading "or" is ignored; old rules without join stay all-must-match
  assert.equal(cleanConditions([{ field: "city", op: "is", value: "Pune", join: "or" }])![0].join, undefined);
  assert.equal(leadMatches({ notes: "a", city: "x" }, [{ field: "notes", op: "contains", value: "a" }, { field: "city", op: "is", value: "y" }]), false);
  assert.equal(describeConds(conds), "Notes contains any of “white labelling” and Notes contains none of “wedding”, or City is “Pune”");
});

test("industry packs: off by default, need their app, follow the app's access", async () => {
  const { parseEnabled } = await import("../lib/modules");
  const { userHasApp, apiApp } = await import("../lib/apps");
  assert.equal(parseEnabled(null).includes("repair"), false); // no saved choice: apps on, packs off
  assert.equal(parseEnabled(JSON.stringify(["crm", "repair"])).includes("repair"), true);
  assert.equal(parseEnabled(JSON.stringify(["invoice", "repair"])).includes("repair"), false); // CRM off → pack off
  assert.equal(apiApp("/api/repair/jobs"), "repair");
  assert.equal(userHasApp({ role: "user", apps: ["crm"] }, "repair"), true);
  assert.equal(userHasApp({ role: "user", apps: ["invoice"] }, "repair"), false);
});

test("marketing feed: campaign data and money only, never personal details", async () => {
  const { leadFeed, landingPath } = await import("../lib/marketing-feed");
  const stage = db.stage.first()!;
  db.lead.create({
    name: "Feed Person", phone: "+91 90000 11111", email: "feed@example.com", stageId: stage.id, source: "website", value: 25000,
    utmSource: "google", utmMedium: "cpc", utmCampaign: "Brand – Bengaluru", gclid: "abc123", landingPage: "https://x.com/quote?email=feed@example.com#top", referrer: "https://www.google.com/search?q=private",
    extra: JSON.stringify({ ctwa_clid: "c1", ad_id: "998", ad_headline: "Carton water" }),
  });
  const { leads } = leadFeed("2000-01-01", null);
  const f = leads.find((l) => l.utm.campaign === "Brand – Bengaluru")!;
  assert.ok(f);
  assert.equal(f.value, 25000);
  assert.equal(f.clicks.google, true);
  assert.equal(f.clicks.whatsappAd, true);
  assert.equal(f.ad.id, "998");
  assert.equal(f.landingPath, "x.com/quote");
  assert.equal(f.referrerHost, "www.google.com");
  const text = JSON.stringify(leads);
  for (const pii of ["Feed Person", "90000", "feed@example.com", "abc123", "private"]) assert.equal(text.includes(pii), false, pii);
  assert.equal(landingPath("not a url?q=1"), "not a url");
});

test("Marketing Hub key: shown once, stored hashed, replaced by a new one", async () => {
  const { createMarketingKey, marketingKeyMatches, revokeMarketingKey, marketingKeyInfo } = await import("../lib/marketing-feed");
  const k1 = createMarketingKey();
  assert.match(k1, /^dbs_mh_/);
  assert.equal(marketingKeyMatches(k1), true);
  assert.notEqual(db.settings.get("marketing.feedKeyHash"), k1);
  const k2 = createMarketingKey();
  assert.equal(marketingKeyMatches(k1), false);
  assert.equal(marketingKeyMatches(k2), true);
  assert.equal(marketingKeyMatches("dbs_pat_x"), false);
  revokeMarketingKey();
  assert.equal(marketingKeyInfo().exists, false);
  assert.equal(marketingKeyMatches(k2), false);
});

test("security: lead.update only sets known columns, file ids never leave the upload folder", async () => {
  const { safeFileId } = await import("../lib/db");
  const stage = db.stage.first()!;
  const lead = db.lead.create({ name: "Guard", stageId: stage.id });
  // A crafted key (e.g. from a planted WhatsApp flow) is dropped instead of becoming SQL
  const after = db.lead.update(lead.id, { "notes = (SELECT 1), name": "x", company: "Safe Co" } as never);
  assert.equal(after.company, "Safe Co");
  assert.equal(after.name, "Guard");
  assert.equal(safeFileId("clxyz123abc"), "clxyz123abc");
  assert.equal(safeFileId("../.session-secret"), "_invalid_");
  assert.equal(safeFileId("a/b"), "_invalid_");
  assert.ok(!db.leadAttachment.filePath("../.session-secret").includes(".."));
});

test("security: WhatsApp flow steps may only save into known lead fields", () => {
  assert.equal(okSaveTarget("zip"), true);
  assert.equal(okSaveTarget("custom:budget"), true);
  assert.equal(okSaveTarget("notes = (SELECT 1), name"), false);
  const cfg = parseFlow(JSON.stringify({ steps: [
    { id: "a", ask: "PIN?", save: "zip", kind: "text" },
    { id: "b", ask: "Evil?", save: "stageId = 'won', name", kind: "text" },
  ] }));
  assert.deepEqual(cfg.steps.map((s: { id: string }) => s.id), ["a"]);
});
