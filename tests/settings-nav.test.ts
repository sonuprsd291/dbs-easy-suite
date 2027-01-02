// The Settings hub's menu: every old link still lands somewhere, and search opens the right sub-tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALIAS, HUB, SUBTABS, searchSettings, type TabId } from "../components/settings/settings-nav";

const ids = HUB.flatMap((g) => g.items.map((i) => i.id));
const first = (q: string) => { const h = searchSettings(HUB, (t) => SUBTABS[t] ?? [], q)[0]; return h && `${h.item.id}${h.sub ? `/${h.sub.id}` : ""}`; };

test("each settings page is listed once", () => assert.equal(new Set(ids).size, ids.length));

test("old links point at pages and sub-tabs that exist", () => {
  for (const [old, to] of Object.entries(ALIAS)) {
    const [tab, sub] = to.split("/") as [TabId, string?];
    if (!tab.startsWith("pack:")) assert.ok(ids.includes(tab), `${old} → ${to}`);
    if (sub) assert.ok(SUBTABS[tab]?.some((s) => s.id === sub), `${old} → ${to}`);
  }
});

test("search understands everyday words and opens the sub-tab", () => {
  assert.equal(first("logo"), "general/branding");
  assert.equal(first("STOP"), "whatsapp/replies");
  assert.equal(first("backup"), "data/backups");
  assert.equal(first("licence"), "plan/licence");
  assert.equal(first("smtp"), "notifications/email");
  assert.equal(first("team"), "team");
  assert.equal(first("zzz"), undefined);
});
