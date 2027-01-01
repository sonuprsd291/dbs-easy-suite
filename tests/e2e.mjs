// End-to-end checks against a running server:  BASE=http://localhost:3000 node tests/e2e.mjs
// Needs a fresh database (first-run setup is used to create the admin).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BASE = process.env.BASE || "http://localhost:3000";
const jar = () => { const c = new Map(); return {
  async f(path, init = {}) {
    const res = await fetch(BASE + path, { ...init, redirect: "manual", headers: { "content-type": "application/json", cookie: [...c].map(([k, v]) => `${k}=${v}`).join("; "), ...(init.headers || {}) } });
    for (const sc of res.headers.getSetCookie?.() ?? []) { const [kv] = sc.split(";"); const i = kv.indexOf("="); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    return res;
  } }; };
const json = async (r) => r.json();
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

const admin = jar(), member = jar(), anon = jar();

// first-run setup
{
  const s = await json(await anon.f("/api/auth/setup"));
  if (s.needsSetup) {
    const r = await admin.f("/api/auth/setup", { method: "POST", body: JSON.stringify({ name: "Admin", email: "admin@example.com", password: "AdminPass#2026" }) });
    assert.ok(r.ok, "setup");
  } else {
    const r = await admin.f("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "admin@example.com", password: "AdminPass#2026" }) });
    assert.ok(r.ok, "login");
  }
  ok("admin signed in");
}

assert.equal((await anon.f("/api/pipeline")).status, 401); ok("API needs sign-in");
assert.equal((await anon.f("/api/leads/export")).status, 401); ok("export needs sign-in");
// Apps installed on their own: the start page survives signing in, and each app owns only its own pages
{
  const to = new URL((await anon.f("/hr?pwa=hr")).headers.get("location"), BASE);
  assert.equal(to.pathname, "/login"); assert.equal(to.searchParams.get("next"), "/hr?pwa=hr");
  const chrome = { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36" };
  const hr = await json(await anon.f("/manifest.json?app=hr", { headers: chrome }));
  assert.equal(hr.scope, "/hr"); assert.ok(hr.start_url.startsWith(hr.scope));
  const suite = await json(await anon.f("/manifest.json", { headers: chrome }));
  assert.equal(suite.id, "/"); assert.ok(suite.start_url.startsWith(suite.scope));
  ok("each installed app has its own pages");
}
assert.equal((await admin.f("/api/settings", { method: "POST", headers: { "sec-fetch-site": "cross-site" }, body: "{}" })).status, 403);
ok("cross-origin browser requests cannot write settings");

const mk = await admin.f("/api/users", { method: "POST", body: JSON.stringify({ name: "Member", email: "member@example.com", password: "MemberPass#2026", role: "user" }) });
const memberUser = mk.status === 409 ? null : await json(mk);
const login = await member.f("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "member@example.com", password: "MemberPass#2026" }) });
assert.ok(login.ok); const memberId = (await json(login)).user.id; ok("member signed in");

const createContact = (as) => as.f("/api/contacts", { method: "POST", body: JSON.stringify({ name: "Restricted contact", email: "restricted-contact@example.com" }) });
assert.equal((await createContact(admin)).status, 201);
assert.equal((await createContact(member)).status, 409);
ok("contact duplicate lookup respects record permissions");

const mine = await json(await admin.f("/api/leads", { method: "POST", body: JSON.stringify({ name: "Mine Lead", phone: "+91 90000 00001", assignedTo: memberId }) }));
const theirs = await json(await admin.f("/api/leads", { method: "POST", body: JSON.stringify({ name: "Not Yours", phone: "+91 90000 00002" }) }));

// scoping
const board = await json(await member.f("/api/pipeline"));
const names = board.flatMap((s) => s.leads.map((l) => l.name));
assert.ok(names.includes("Mine Lead")); assert.ok(!names.includes("Not Yours")); ok("member sees only own leads on the board");
assert.equal((await member.f(`/api/leads/${theirs.id}`)).status, 404); ok("member can't open someone else's lead");
assert.equal((await member.f(`/api/leads/${theirs.id}`, { method: "PATCH", body: JSON.stringify({ name: "x" }) })).status, 404); ok("member can't edit someone else's lead");
assert.equal((await member.f(`/api/leads/${theirs.id}/comments`)).status, 404); ok("member can't read comments of someone else's lead");
assert.equal((await member.f(`/api/leads/${mine.id}`, { method: "DELETE" })).status, 403); ok("member can't delete leads");
const bulk = await json(await member.f("/api/leads/bulk", { method: "POST", body: JSON.stringify({ ids: [mine.id, theirs.id], action: "update", assignedTo: memberId }) }));
assert.equal(bulk.updated, 1); ok("bulk update skips leads the member can't see");
const csv = await (await member.f("/api/leads/export")).text();
assert.ok(csv.includes("Mine Lead") && !csv.includes("Not Yours")); ok("member export only has own leads");
assert.equal((await member.f("/api/leads/import", { method: "POST", body: JSON.stringify({ rows: [["name"], ["x"]], mapping: { name: 0 } }) })).status, 403); ok("member can't import");
assert.equal((await member.f("/api/system/backup")).status, 403); ok("member can't list backups");
assert.equal((await member.f("/api/audit")).status, 403); ok("member can't read the audit log");
assert.equal((await anon.f("/api/settings/email-log")).status, 401);
assert.equal((await member.f("/api/settings/email-log")).status, 403);
const outgoingEmail = await admin.f("/api/settings/email-log");
assert.equal(outgoingEmail.status, 200);
assert.equal(outgoingEmail.headers.get("cache-control"), "private, no-store");
assert.ok(Array.isArray((await json(outgoingEmail)).entries));
ok("outgoing email log is private to admins");

// duplicates
const dup = await admin.f("/api/leads", { method: "POST", body: JSON.stringify({ name: "Again", phone: "090000 00001" }) });
assert.equal(dup.status, 409); ok("creating a duplicate is flagged");
// One open lead per phone number: a second open lead for the same number is refused even when forced
const forced = await admin.f("/api/leads", { method: "POST", body: JSON.stringify({ name: "Again", phone: "090000 00001", force: true }) });
assert.equal(forced.status, 409); assert.equal((await json(forced)).blocked, true); ok("same number can't get a second open lead");
await admin.f("/api/leads", { method: "POST", body: JSON.stringify({ name: "Mail Person", email: "dup@example.com" }) });
assert.equal((await admin.f("/api/leads", { method: "POST", body: JSON.stringify({ name: "Mail Person 2", email: "dup@example.com" }) })).status, 409);
assert.equal((await admin.f("/api/leads", { method: "POST", body: JSON.stringify({ name: "Mail Person 2", email: "dup@example.com", force: true }) })).status, 201); ok("email duplicate warns and can be forced");

// import
const imp = await json(await admin.f("/api/leads/import", { method: "POST", body: JSON.stringify({ rows: [["Name", "Phone"], ["Imported One", "+91 91111 11111"], ["Imported One Again", "+91 91111 11111"], ["", "1"]], mapping: { name: 0, phone: 1 } }) }));
assert.deepEqual([imp.created, imp.skipped, imp.invalid], [1, 1, 1]); ok("import creates, skips duplicates, counts blanks");

// follow-up + lost reason + today
await admin.f(`/api/leads/${mine.id}`, { method: "PATCH", body: JSON.stringify({ nextFollowUpAt: new Date(Date.now() - 3600e3).toISOString() }) });
const today = await json(await member.f("/api/today"));
assert.ok(today.followUps.some((l) => l.id === mine.id)); ok("overdue follow-up shows on Today");

// backup
assert.equal((await admin.f("/api/system/backup", { method: "POST" })).status, 201); ok("admin can make a backup");
const list = await json(await admin.f("/api/system/backup")); assert.ok(list.length >= 1); ok("backup is listed");
assert.equal((await admin.f(`/api/system/backup?download=${encodeURIComponent("../../etc/passwd")}`)).status, 404); ok("backup download can't escape the folder");

// templates + audit
assert.equal((await admin.f("/api/templates", { method: "POST", body: JSON.stringify({ name: "Hi", body: "Hi {{first_name}}" }) })).status, 201); ok("template saved");
assert.ok((await json(await admin.f("/api/audit"))).some((r) => r.action === "leads.import")); ok("admin actions are logged");

// team chat
assert.equal((await anon.f("/api/team-chat")).status, 401);
assert.equal((await admin.f("/team-chat")).status, 200);
const peerChat = `/api/team-chat?with=${memberId}`;
const adminId = (await json(await admin.f("/api/team-chat"))).me;
const senderChat = `/api/team-chat?with=${adminId}`;
const sendChat = (jar, path, fields) => jar.f(path, { method: "POST", body: JSON.stringify({ clientId: randomUUID(), ...fields }) });
assert.equal((await admin.f("/api/team-chat?with=unknown")).status, 404);
const firstMessage = { clientId: randomUUID(), body: "Internal DM", record: { kind: "lead", id: theirs.id } };
assert.equal((await sendChat(admin, peerChat, firstMessage)).status, 201);
assert.equal((await sendChat(admin, peerChat, firstMessage)).status, 200);
const room = await json(await member.f("/api/team-chat"));
assert.ok(!room.messages.some(message => message.body === "Internal DM"));
assert.equal(room.threads.find(thread => thread.id === adminId).unread, 1);
const direct = await json(await member.f(senderChat));
assert.equal(direct.messages.length, 1);
assert.equal(direct.messages[0].body, "Internal DM");
assert.equal(direct.messages[0].link, null);
assert.equal((await member.f("/api/team-chat", { method: "PATCH", body: JSON.stringify({ id: direct.messages[0].id }) })).status, 404);
assert.equal((await json(await member.f(senderChat, { method: "PATCH", body: JSON.stringify({ id: direct.messages[0].id }) }))).unread, 0);
assert.equal((await sendChat(member, senderChat, { record: { kind: "lead", id: theirs.id } })).status, 404);
assert.equal((await sendChat(admin, peerChat, { record: { kind: "lead", id: mine.id } })).status, 201);
assert.equal((await json(await member.f(senderChat))).messages.at(-1).link.href, `/crm/leads/${mine.id}`);
assert.equal((await sendChat(member, "/api/team-chat", { body: "Team room message" })).status, 201);
assert.ok((await json(await admin.f("/api/team-chat"))).messages.some(message => message.body === "Team room message"));
const observer = jar();
const createObserver = await admin.f("/api/users", { method: "POST", body: JSON.stringify({ name: "Chat Observer", email: "observer@example.com", password: "ObserverPass#2026", role: "user" }) });
assert.equal(createObserver.status, 201);
assert.ok((await observer.f("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "observer@example.com", password: "ObserverPass#2026" }) })).ok);
assert.deepEqual((await json(await observer.f(senderChat))).messages, []);
assert.ok(!(await json(await observer.f("/api/notifications"))).items.some(item => item.kind === "team-chat"));
ok("Team Chat respects membership, private conversations, read state, and linked record permissions");
const originalId = direct.messages[0].id;
const reactTo = (as, path, selected, emoji = "👍") => as.f(path, { method: "PATCH",
  body: JSON.stringify({ action: "reaction", id: originalId, emoji, selected }) });
assert.equal((await reactTo(member, "/api/team-chat", true)).status, 404);
assert.equal((await reactTo(observer, senderChat, true)).status, 404);
assert.equal((await reactTo(member, senderChat, true, "invalid")).status, 400);
assert.deepEqual((await json(await reactTo(member, senderChat, true))).reactions, [{ emoji: "👍", count: 1, mine: 1 }]);
assert.deepEqual((await json(await reactTo(member, senderChat, true))).reactions, [{ emoji: "👍", count: 1, mine: 1 }]);
assert.deepEqual((await json(await admin.f(peerChat))).messages.find(message => message.id === originalId).reactions, [{ emoji: "👍", count: 1, mine: 0 }]);
assert.deepEqual((await json(await reactTo(member, senderChat, false))).reactions, []);
assert.equal((await sendChat(member, "/api/team-chat", { body: "Cross-channel reply", replyTo: originalId })).status, 404);
const answer = { clientId: randomUUID(), body: "Acknowledged by teammate", replyTo: originalId };
assert.equal((await sendChat(member, senderChat, answer)).status, 201);
assert.equal((await sendChat(member, senderChat, answer)).status, 200);
assert.equal((await sendChat(member, senderChat, { ...answer, replyTo: null })).status, 409);
const found = (await json(await admin.f(peerChat + "&q=acknowledged"))).messages;
assert.equal(found.length, 1);
assert.equal(found[0].reply.preview, "Internal DM");
assert.equal(found[0].reply.id, originalId);
assert.deepEqual((await json(await observer.f(senderChat + "&q=internal"))).messages, []);
assert.deepEqual((await json(await member.f("/api/team-chat?q=internal"))).messages, []);
ok("Team Chat replies, reactions and message search stay within the conversation");


// a changed password also cuts off personal tokens and connected AI assistants; one admin can't take over another
{
  const post = (j, path, b, method = "POST") => j.f(path, { method, body: JSON.stringify(b) });
  const u = await json(await post(admin, "/api/users", { name: "Second Admin", email: "second@example.com", password: "SecondPass#2026", role: "admin" }));
  const uid = u.id ?? u.user.id, second = jar();
  assert.ok((await post(second, "/api/auth/login", { email: "second@example.com", password: "SecondPass#2026" })).ok);
  const t = await json(await post(second, "/api/account/tokens", { name: "Test", scope: "read" }));
  assert.match(t.token, /^dbs_pat_/);
  const mcp = async () => (await fetch(BASE + "/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${t.token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })).status;
  assert.equal(await mcp(), 200);
  assert.ok((await post(second, "/api/auth/password", { currentPassword: "SecondPass#2026", newPassword: "ChangedPass#2026" })).ok);
  assert.equal(await mcp(), 401); ok("changing a password cuts off personal tokens");
  const third = await json(await post(admin, "/api/users", { name: "Third Admin", email: "third@example.com", password: "ThirdPass#2026", role: "admin" }));
  assert.equal((await post(second, `/api/users/${third.id ?? third.user.id}`, { password: "Hijacked#2026" }, "PATCH")).status, 403);
  assert.equal((await post(admin, `/api/users/${uid}`, { password: "OwnerReset#2026" }, "PATCH")).status, 200); ok("only the Owner resets another admin's password");
}

// login throttling
for (let i = 0; i < 12; i++) await anon.f("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password" }) });
assert.equal((await anon.f("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password" }) })).status, 429); ok("repeated bad logins are throttled");

console.log(`\n${n} checks passed`);
void memberUser;
