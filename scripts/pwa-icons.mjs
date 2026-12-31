// Draws each app's icons (public/pwa/<app>-<size>.png, and <app>-badge.png for the Android status bar).
// One family: full-bleed app colour with a soft light from the top left, and a bold two-tone white symbol
// drawn for that app, kept inside the safe area so Android's round/squircle crop never cuts it.
// node scripts/pwa-icons.mjs "$PWD" public/pwa   (needs Playwright)
import { createRequire } from "node:module"; const { chromium } = createRequire(process.cwd() + "/x.js")("playwright");
import path from "node:path";
const out = process.argv[3];

// Symbols on a 48×48 grid. "a" = full white, "b" = the softer second layer (depth), "c" = cut-outs in the app colour.
const apps = {
  // CRM: a person in front of a chat bubble (leads and conversations)
  crm: ["#4338ca", "#6366f1", `
    <path class="b" d="M14 6h22a6 6 0 0 1 6 6v11a6 6 0 0 1-6 6h-3l-5 5v-5h-1"/>
    <circle class="a" cx="17" cy="21" r="7"/>
    <path class="a" d="M4 42c0-7.2 5.8-12 13-12s13 4.8 13 12z"/>`],
  // Invoice: a bill with a folded corner, ₹ and lines
  invoice: ["#0f766e", "#14b8a6", `
    <path class="a" d="M11 4h18l10 10v28a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>
    <path class="b" d="M29 4v8a2 2 0 0 0 2 2h8z"/>
    <path class="c" d="M16 17h10M16 21h10M20 17c4.5 0 5 8-1 8l6 6" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    <rect class="c" x="15" y="35" width="18" height="2.6" rx="1.3"/>`],
  // Projects: a board with three columns of cards
  projects: ["#b45309", "#f59e0b", `
    <rect class="b" x="4" y="6" width="40" height="36" rx="6"/>
    <rect class="a" x="8" y="11" width="9" height="16" rx="2.5"/>
    <rect class="a" x="19.5" y="11" width="9" height="24" rx="2.5"/>
    <rect class="a" x="31" y="11" width="9" height="11" rx="2.5"/>`],
  // Accounts: a ledger chart, bars rising with a coin
  accounts: ["#5b21b6", "#8b5cf6", `
    <rect class="b" x="6" y="26" width="8" height="16" rx="2.5"/>
    <rect class="a" x="18" y="18" width="8" height="24" rx="2.5"/>
    <rect class="b" x="30" y="30" width="8" height="12" rx="2.5"/>
    <circle class="a" cx="35" cy="13" r="8"/>
    <path class="c" d="M32 10h6M32 13h6M34 10c2.6 0 2.9 5-.6 5l3.6 3.6" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`],
  // Inventory: a three-sided box
  inventory: ["#7e22ce", "#c084fc", `
    <path class="a" d="M24 4 42 13 24 22 6 13z"/>
    <path class="b" d="M6 15.5 22.5 24v20L6 35.5z"/>
    <path class="a" d="M42 15.5 25.5 24v20L42 35.5z" opacity=".82"/>`],
  // HR: an ID badge with a clip
  hr: ["#be185d", "#f472b6", `
    <rect class="b" x="19" y="2" width="10" height="9" rx="2.5"/>
    <rect class="a" x="7" y="8" width="34" height="36" rx="5"/>
    <circle class="c" cx="24" cy="22" r="5.5"/>
    <path class="c" d="M14.5 37c0-5.4 4.3-8.5 9.5-8.5s9.5 3.1 9.5 8.5z"/>`],
  // Email: an envelope with the flap open
  email: ["#0369a1", "#38bdf8", `
    <path class="b" d="M4 18 24 6l20 12v4L24 34 4 22z"/>
    <rect class="a" x="10" y="12" width="28" height="18" rx="2" opacity=".55"/>
    <path class="a" d="M4 20l20 13 20-13v18a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/>`],
  // Calendar: a page with rings, a header and a marked day
  calendar: ["#0e7490", "#22d3ee", `
    <rect class="a" x="5" y="9" width="38" height="34" rx="6"/>
    <path class="b" d="M5 15a6 6 0 0 1 6-6h26a6 6 0 0 1 6 6v4H5z"/>
    <rect class="a" x="13" y="4" width="4" height="10" rx="2"/>
    <rect class="a" x="31" y="4" width="4" height="10" rx="2"/>
    <rect class="c" x="11" y="24" width="6" height="5" rx="1.5" opacity=".35"/><rect class="c" x="21" y="24" width="6" height="5" rx="1.5" opacity=".35"/>
    <rect class="c" x="31" y="24" width="6" height="5" rx="1.5"/><rect class="c" x="11" y="33" width="6" height="5" rx="1.5" opacity=".35"/>
    <rect class="c" x="21" y="33" width="6" height="5" rx="1.5" opacity=".35"/>`],
  // Ads: a megaphone with sound waves
  paid: ["#be123c", "#fb7185", `
    <path class="b" d="M12 30h8l3 12a2 2 0 0 1-2 2h-4a3 3 0 0 1-3-2.4z"/>
    <path class="a" d="M8 16h11L36 6v34L19 30H8a4 4 0 0 1-4-4v-6a4 4 0 0 1 4-4z"/>
    <path class="b" d="M39 16a8 8 0 0 1 0 14z"/>`],
  // WhatsApp marketing: a chat bubble going out to many
  whatsapp: ["#15803d", "#4ade80", `
    <path class="a" d="M20 5C10.6 5 3 12 3 20.7c0 3.4 1.2 6.5 3.2 9L4 38l9-2.6a18 18 0 0 0 7 1.3c9.4 0 17-7 17-15.9S29.4 5 20 5z"/>
    <path class="b" d="M40 17a15 15 0 0 1-2 22l2 6-7-2a20 20 0 0 1-10-1c10-1 18-9 17-25z"/>
    <circle class="c" cx="13" cy="21" r="2"/><circle class="c" cx="20" cy="21" r="2"/><circle class="c" cx="27" cy="21" r="2"/>`],
};

// Status-bar versions where the colour layers would merge into one block
const badgeGlyph = {
  projects: `<rect class="a" x="5" y="7" width="10" height="20" rx="3"/><rect class="a" x="19" y="7" width="10" height="34" rx="3"/><rect class="a" x="33" y="7" width="10" height="14" rx="3"/>`,
  email: `<path class="a" d="M4 14a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path class="c" d="M7 14l17 12 17-12" fill="none" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  crm: `<path class="a" d="M16 4h22a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6h-3l-5 5v-5h-2"/><circle class="c" cx="17" cy="21" r="9.5"/><path class="c" d="M1.5 44c0-9 7-14.5 15.5-14.5S32.5 35 32.5 44z"/><circle class="a" cx="17" cy="21" r="7"/><path class="a" d="M4 44c0-7.2 5.8-12 13-12s13 4.8 13 12z"/>`,
};

const icon = (c1, c2, glyph, size) => `<html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;position:relative;overflow:hidden;background:
  radial-gradient(120% 90% at 18% 10%, ${c2} 0%, transparent 62%), linear-gradient(160deg, ${c2} 0%, ${c1} 78%);">
  <div style="position:absolute;inset:0;background:radial-gradient(80% 50% at 50% 115%, rgba(0,0,0,.22), transparent 70%)"></div>
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${Math.round(size * 0.5)}" height="${Math.round(size * 0.5)}"
    style="position:absolute;left:25%;top:25%;overflow:visible;filter:drop-shadow(0 ${size * 0.012}px ${size * 0.02}px rgba(0,0,0,.22))">
    <style>.a{fill:#fff}.b{fill:#fff;opacity:.55}.c{fill:${c1};stroke:${c1}}</style>${glyph}</svg>
</div></body></html>`;

// Status bar: Android uses only the shape, so the symbol is drawn in one colour (white) on clear
const badge = (glyph, size) => `<html><body style="margin:0;background:transparent">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 52 52" width="${size}" height="${size}">
  <defs><mask id="m"><rect x="-2" y="-2" width="52" height="52" fill="#000"/><g><style>.a,.b{fill:#fff}.c{fill:#000;stroke:#000}</style>${glyph}</g></mask></defs>
  <rect x="-2" y="-2" width="52" height="52" fill="#fff" mask="url(#m)"/></svg></body></html>`;

const br = await chromium.launch();
const page = await br.newPage();
for (const [id, [c1, c2, glyph]] of Object.entries(apps)) {
  for (const size of [192, 512, 180]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(icon(c1, c2, glyph, size));
    await page.screenshot({ path: path.join(out, `${id}-${size}.png`), clip: { x: 0, y: 0, width: size, height: size } });
  }
  await page.setViewportSize({ width: 96, height: 96 });
  await page.setContent(badge(badgeGlyph[id] ?? glyph, 96));
  await page.screenshot({ path: path.join(out, `${id}-badge.png`), clip: { x: 0, y: 0, width: 96, height: 96 }, omitBackground: true });
}
await br.close();
