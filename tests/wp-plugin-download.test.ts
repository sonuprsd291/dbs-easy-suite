import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wp-plugin-test-")), "test.db");
process.env.SESSION_SECRET ||= "test-session-secret-test-session-secret";

/* eslint-disable @typescript-eslint/no-explicit-any */
let route: any, session: any, inbound: any, admin: any, staff: any;
before(async () => {
  const db = (await import("../lib/db")).default as any;
  session = await import("../lib/session");
  inbound = await import("../lib/inbound");
  route = await import("../app/api/leads/inbound/plugin/route");
  admin = db.user.create({ name: "A", email: "a@example.com", role: "admin", passwordHash: "x" });
  staff = db.user.create({ name: "S", email: "s@example.com", role: "user", passwordHash: "x" });
});

const get = (headers: Record<string, string> = {}, q = "?download=1") => route.GET(new NextRequest("http://crm.test/api/leads/inbound/plugin" + q, { headers }));
const cookie = (u: any) => ({ cookie: `${session.SESSION_COOKIE}=${session.signSession({ uid: u.id, role: u.role, ver: u.sessionVersion })}` });

test("DBS Easy Form download: site key or admin session only", async () => {
  assert.equal((await get()).status, 401);
  assert.equal((await get(cookie(staff))).status, 401);
  assert.equal((await get({ ...cookie(admin), "x-crm-key": "crm_wrong" })).status, 401);
  for (const h of [cookie(admin), { "x-crm-key": inbound.getInboundKey() }]) {
    const r = await get(h);
    assert.equal(r.status, 200);
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 2).toString(), "PK");
  }
  const info = await (await get(cookie(admin), "")).json();
  assert.match(info.version, /^\d+\.\d+\.\d+$/);
});
