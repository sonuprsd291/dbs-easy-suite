// Draws each app's icons: public/pwa/<app>.svg (used inside the product), <app>-<size>.png (installed app, white to the
// edges with the symbol inside Android's round crop) and <app>-badge.png (Android status bar), <app>-tab.png (browser tab), plus the README strip.
// The symbols and colours live in brand-glyphs.mjs.
// node scripts/pwa-icons.mjs "$PWD" public/pwa   (needs Playwright)
import { createRequire } from "node:module"; const { chromium } = createRequire(process.cwd() + "/x.js")("playwright");
import fs from "node:fs";
import path from "node:path";
import { GLYPHS, silhouette } from "./brand-glyphs.mjs";
const out = process.argv[3];

const icon = (glyph, size) => `<html><body style="margin:0;background:#fff">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}" style="display:block"><g transform="translate(7.68 7.68) scale(.68)">${glyph}</g></svg></body></html>`;

// Status bar: Android uses only the shape, so the symbol is drawn in one colour (white) on clear
const badge = (glyph, size) => `<html><body style="margin:0;background:transparent">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}" style="display:block">
  <defs><mask id="m"><rect width="48" height="48" fill="#000"/>${silhouette(glyph)}</mask></defs>
  <rect width="48" height="48" fill="#fff" mask="url(#m)"/></svg></body></html>`;

const br = await chromium.launch();
const page = await br.newPage();
for (const [id, glyph] of Object.entries(GLYPHS)) {
  fs.writeFileSync(path.join(out, `${id}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">${glyph}</svg>\n`);
  if (id === "chat") continue; // not an installable app
  for (const size of [192, 512, 180]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(icon(glyph, size));
    await page.screenshot({ path: path.join(out, `${id}-${size}.png`), clip: { x: 0, y: 0, width: size, height: size } });
  }
  await page.setViewportSize({ width: 64, height: 64 });
  await page.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 44 44" width="64" height="64" style="display:block">${glyph}</svg></body></html>`);
  await page.screenshot({ path: path.join(out, `${id}-tab.png`), clip: { x: 0, y: 0, width: 64, height: 64 }, omitBackground: true });
  await page.setViewportSize({ width: 96, height: 96 });
  await page.setContent(badge(glyph, 96));
  await page.screenshot({ path: path.join(out, `${id}-badge.png`), clip: { x: 0, y: 0, width: 96, height: 96 }, omitBackground: true });
}
// README strip: white tiles with a hairline edge, so they show on GitHub's light and dark pages
const strip = Object.entries(GLYPHS).filter(([id]) => id !== "chat").map(([, g], i) =>
  `<g transform="translate(${i * 216} 0)"><rect x="1.5" y="1.5" width="189" height="189" rx="43" fill="#fff" stroke="#d9dce5" stroke-width="3"/><g transform="translate(27 27) scale(2.875)">${g}</g></g>`);
const sw = strip.length * 216 - 24;
await page.setViewportSize({ width: sw, height: 192 });
await page.setContent(`<html><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${sw}" height="192" style="display:block">${strip.join("")}</svg></body></html>`);
await page.screenshot({ path: path.join(out, "../brand/app-icons.png"), omitBackground: true });
await br.close();
