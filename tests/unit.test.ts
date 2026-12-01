import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { customDateBounds, matchesPipelineDate, pipelineDateBounds } from "../lib/pipeline-date-range";
import { presetAutomationValues, WA_TEMPLATE_PRESETS } from "../lib/wa-template-presets";
import { parseInvoiceRecipients } from "../lib/invoice-recipients";
import { cleanConditions, describeConds, leadMatches } from "../lib/automation-fields";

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

// ── Accounts: statements, imports and the books ───────────────────────────────

test("bank statement: Dr/Cr type column and 1234.00DR suffix", async () => {
  const { readStatement } = await import("../lib/accounts-bank");
  const a = readStatement("Date,Narration,Amount,Debit/Credit\n01/04/2026,Rent,5000,DR\n02/04/2026,Acme paid,12000,CR\n") as any;
  assert.deepEqual(a.rows.map((r: any) => r.amount), [-500000, 1200000]);
  // A short row (no Dr/Cr cell) falls back to the suffix on the amount instead of failing
  const s = readStatement("Date,Narration,Amount,Dr/Cr\n20/11/2026,Courier,250.00,DR\n21/11/2026,Aqua refund,99.00CR\n") as any;
  assert.deepEqual(s.rows.map((r: any) => r.amount), [-25000, 9900]);
  const b = readStatement("Txn Date,Description,Amount\n01-04-2026,Fee,1234.00DR\n02-04-2026,Refund,10.50 Cr\n") as any;
  assert.deepEqual(b.rows.map((r: any) => r.amount), [-123400, 1050]);
  const c = readStatement("Date,Narration,Withdrawal Amt,Deposit Amt\n01/04/26,Card,\"1,000.00\",\n02/04/26,Aqua,,250\n") as any;
  assert.deepEqual(c.rows.map((r: any) => r.amount), [-100000, 25000]);
});

test("migration reader: unclosed tags and huge column refs stay fast and bounded", async () => {
  const { readTallyXml, blocks } = await import("../lib/migrate/read");
  const t0 = Date.now();
  const bad = "<ENVELOPE>" + "<LEDGER NAME=\"x\">".repeat(200_000);
  assert.equal(readTallyXml(bad).ledgers.length, 0);
  assert.ok(Date.now() - t0 < 2000, "no quadratic scan");
  const ok = readTallyXml('<ENVELOPE><LEDGER NAME="Acme Traders"><PARENT>Sundry Debtors</PARENT><OPENINGBALANCE>-1500.00</OPENINGBALANCE></LEDGER></ENVELOPE>');
  assert.equal(ok.ledgers[0].name, "Acme Traders");
  assert.equal(ok.ledgers[0].opening, -150000);
  assert.deepEqual([...blocks("<a>1</a><ab>x</ab><a/><a k=\"v\">2</a>", "a")].map((b) => b.body), ["1", "", "2"]);
});

test("books: multiple banks, matches survive edits, lock date, vendor change, GST order", async () => {
  const ac = await import("../lib/accounts-db");
  const bank = await import("../lib/accounts-bank");
  const rep = await import("../lib/accounts-reports");
  const mk = (name: string, ob: number) => ac.accounts.create({ code: "", name, type: "asset", sub: "bank", description: null, bankName: "Aqua Bank", accountNo: "000111222" + name.length, ifsc: null, openingBalance: ob });
  ac.saveAcSettings({ startDate: "2026-04-01" });
  const A = mk("Acme Current", 1_000_000), B = mk("Acme Savings", 0);
  // Two banks, a transfer between them
  bank.transfer(A.id, B.id, 200_000, "2026-04-05", "Move", null);
  assert.equal(ac.accountBalance(A.id), 800_000);
  assert.equal(ac.accountBalance(B.id), 200_000);
  // Expense paid from bank A, matched to its statement line
  const rent = ac.accounts.list().find((a) => a.name === "Rent Expense")!;
  const input = (notes: string | null) => ({ kind: "expense" as const, vendorId: null, vendorName: "Aqua Estates", vendorGstin: null, billNo: null, date: "2026-04-10", dueDate: null,
    placeOfSupply: null, items: [{ description: "April rent", accountId: rent.id, amount: 50_000, gstRate: 0 }], claimItc: false, tdsSection: null, tdsRate: 0, paidFromAccountId: A.id, notes });
  const exp = ac.bills.create(input(null), null);
  const imp = bank.importStatement(A.id, "Date,Narration,Amount,Dr/Cr\n10/04/2026,Rent April,500,DR\n") as any;
  assert.equal(imp.matched, 1);
  const line = () => (bank.lines(A.id)[0]);
  assert.equal(line().status, "matched");
  ac.bills.update(exp.id, input("Paid by NEFT")); // notes only: still matched
  assert.equal(line().status, "matched");
  // Ignoring a matched line is refused
  assert.match(String(await bank.actOnLine(line().id, { action: "ignore" }, null)), /Undo the match/);
  // A line added from the statement can't be undone once the books are locked
  bank.importStatement(B.id, "Date,Narration,Amount,Dr/Cr\n12/04/2026,Bank charges,59,DR\n");
  const fee = bank.lines(B.id).find((l) => l.status === "new")!;
  const charges = ac.accounts.sys("bank_charges");
  assert.equal(await bank.actOnLine(fee.id, { action: "create", accountId: charges.id }, null), null);
  ac.saveAcSettings({ lockDate: "2026-04-30" });
  assert.match(String(await bank.actOnLine(fee.id, { action: "unmatch" }, null)), /closed/);
  ac.saveAcSettings({ lockDate: "" });
  // A bill moved to another vendor takes its payments along
  const v1 = ac.vendors.create({ name: "Acme Supplies", gstin: null, pan: null, state: null, email: null, phone: null, address: null, tdsSection: null, tdsRate: 0, contactId: null, companyId: null });
  const v2 = ac.vendors.create({ name: "Aqua Supplies", gstin: null, pan: null, state: null, email: null, phone: null, address: null, tdsSection: null, tdsRate: 0, contactId: null, companyId: null });
  const billIn = (vid: string, name: string) => ({ ...input(null), kind: "bill" as const, vendorId: vid, vendorName: name, paidFromAccountId: null, dueDate: "2026-05-10" });
  const bill = ac.bills.create(billIn(v1.id, v1.name), null);
  const paid = ac.bills.addPayment(bill.id, { date: "2026-04-20", accountId: B.id, amount: 20_000, tds: 0, reference: null });
  assert.ok(typeof paid !== "string" && paid.paymentId);
  ac.bills.update(bill.id, billIn(v2.id, v2.name));
  const ap = rep.partyBalances("vendor", "2026-04-30");
  assert.equal(ap.find((r) => r.name === "Acme Supplies"), undefined);
  assert.equal(ap.find((r) => r.name === "Aqua Supplies")?.balance, 30_000);
  // Aging as of a past date ignores later payments
  assert.equal(rep.payablesAging("2026-04-15").rows.find((r) => r.id === bill.id)?.due, 50_000);
  // Cash flow: opening + movements = closing, with opening balances in the opening figure
  const cf = rep.cashFlow("2026-04-01", "2026-04-30");
  assert.equal(cf.opening + cf.netOperating + cf.netInvesting + cf.netFinancing, cf.closing);
  assert.ok(cf.opening >= 1_000_000);
  // GST months in order: once a later month is recorded, an earlier one can't be paid again
  (await import("../lib/invoice-db")).getInvoice("__none__"); // Invoicing's tables
  ac.acDb().prepare("INSERT INTO AcJournal (id, date, kind, src, createdAt, updatedAt) VALUES ('g6', '2026-07-15', 'gst', 'gst:2026-06', '', '')").run();
  assert.match(String(rep.recordGstPayment("2026-05", A.id, "2026-06-15", null, null)), /2026-06 is already recorded/);
});
