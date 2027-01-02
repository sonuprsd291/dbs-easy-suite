// On the issuer's install only the Owner sees client licences: not in Settings, the activity log or a downloaded backup.
import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

(globalThis as Record<string, unknown>).AsyncLocalStorage = AsyncLocalStorage;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "licence-"));
process.env.DB_PATH = path.join(dir, "t.db");
const KEY = crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
process.env.LICENCE_PRIVATE_KEY = KEY;
mock.method(crypto, "verify", () => true); // stand in for the signature check, in this process only

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let call: (as: "owner" | "admin", route: string, method: string, o?: { query?: string; id?: string; body?: Json }) => Promise<{ status: number; text: string; body: Json }>;
let people: Record<string, Json>;

before(async () => {
  const { default: db, getDb } = await import("../lib/db");
  const { NextRequest, NextResponse } = await import("next/server");
  const { SESSION_COOKIE } = await import("../lib/session") as Json;
  const { setSessionCookie } = await import("../lib/auth");
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const inRequest = <T>(fn: () => T): T => workAsyncStorage.run({ route: "/api/system", forceStatic: true } as never, () => workUnitAsyncStorage.run({ type: "request", phase: "action" } as never, fn));
  const routes: Json = {
    licence: await import("../app/api/system/licence/route"), issue: await import("../app/api/system/licence/issue/route"),
    backup: await import("../app/api/system/backup/route"), audit: await import("../app/api/audit/route"), user: await import("../app/api/users/[id]/route"),
  };
  const owner = db.user.create({ name: "Asha", email: "a@example.com", passwordHash: "x", role: "admin" });
  const admin = db.user.create({ name: "Ravi", email: "r@example.com", passwordHash: "x", role: "admin" });
  getDb().prepare("UPDATE User SET isOwner = (id = ?)").run(owner.id);
  people = { owner: db.user.findById(owner.id)!, admin: db.user.findById(admin.id)! };
  call = async (as, route, method, o = {}) => {
    const login = NextResponse.json({});
    setSessionCookie(login, new NextRequest("http://crm.test/"), people[as] as never);
    const req = new NextRequest(`http://crm.test/api/x${o.query ?? ""}`, { method, headers: { cookie: `${SESSION_COOKIE}=${login.cookies.get(SESSION_COOKIE)!.value}` }, ...(o.body ? { body: JSON.stringify(o.body) } : {}) });
    const res: Response = await inRequest(() => routes[route][method](req, { params: Promise.resolve({ id: o.id }) }));
    const text = await res.text();
    let body: Json = {}; try { body = JSON.parse(text); } catch { /* a backup file */ }
    return { status: res.status, text, body };
  };
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("another admin can't see, issue, replace or delete client licences", async () => {
  const made = await call("owner", "issue", "POST", { body: { client: "Acme Traders", apps: ["crm"] } });
  assert.equal(made.status, 200, made.text);
  const id = made.body.licence.id;

  const mine = await call("owner", "licence", "GET");
  assert.deepEqual([mine.body.canIssue, mine.body.issued.length, mine.body.issued[0].client], [true, 1, "Acme Traders"]);

  const theirs = await call("admin", "licence", "GET");
  assert.deepEqual([theirs.status, theirs.body.issuer, theirs.body.canIssue, theirs.body.issued], [200, true, false, undefined]);
  assert.ok(!theirs.text.includes("Acme"));

  assert.equal((await call("admin", "issue", "POST", { body: { client: "Sneaky", apps: ["crm"] } })).status, 403);
  assert.equal((await call("admin", "issue", "POST", { body: { client: "Sneaky", apps: ["crm"], editId: id, confirmation: "REPLACE" } })).status, 403);
  assert.equal((await call("admin", "issue", "DELETE", { body: { id, confirmation: "DELETE" } })).status, 403);
  assert.equal((await call("admin", "licence", "POST", { body: { key: made.body.key } })).status, 403);
  assert.deepEqual((await call("owner", "licence", "GET")).body.issued.map((l: Json) => l.id), [id], "the list is untouched");
});

test("the activity log doesn't name clients to another admin", async () => {
  for (const [route, o] of [["audit", {}], ["user", { id: people.owner.id }]] as const) {
    assert.ok((await call("owner", route, "GET", o)).text.includes("Acme Traders"), route);
    const r = await call("admin", route, "GET", o);
    assert.equal(r.status, 200); assert.ok(!r.text.includes("Acme"), route);
  }
});

test("another admin can make a backup but not download it, except on a client's own install", async () => {
  const { name } = (await call("admin", "backup", "POST")).body, query = `?download=${name}`;
  assert.equal((await call("admin", "backup", "GET")).body[0].canDownload, false);
  assert.equal((await call("admin", "backup", "GET", { query })).status, 403);
  assert.equal((await call("owner", "backup", "GET", { query })).status, 200);

  delete process.env.LICENCE_PRIVATE_KEY;
  try {
    assert.equal((await call("admin", "backup", "GET")).body[0].canDownload, true);
    assert.equal((await call("admin", "backup", "GET", { query })).status, 200);
    assert.equal((await call("admin", "licence", "POST", { body: { key: "wrong" } })).status, 400, "a client's admin can still enter a key");
  } finally { process.env.LICENCE_PRIVATE_KEY = KEY; }
});
