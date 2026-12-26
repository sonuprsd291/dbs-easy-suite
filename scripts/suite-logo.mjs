// Draws the DBS Easy Business Suite logo: the mark (four app tiles forming a "D") and the wordmark, with the
// text turned into outlines so the SVG looks the same everywhere. Writes SVGs and PNGs into the output folder.
// node scripts/suite-logo.mjs <plus-jakarta-sans 800 .woff> <600 .woff> <out dir>
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(process.cwd() + "/x.js");
const fontkit = require("fontkit");
const { chromium } = require("playwright");
const [, , bold, semi, out] = process.argv;
fs.mkdirSync(out, { recursive: true });

// The mark on a 48 grid: four tiles; the right two round off on the outside so together they read as a D.
const tiles = (c) => `
  <rect x="6" y="6" width="16" height="16" rx="4.5" fill="${c[0]}"/>
  <path d="M30.5 6H32.5A9.5 9.5 0 0 1 42 15.5V17.5A4.5 4.5 0 0 1 37.5 22H30.5A4.5 4.5 0 0 1 26 17.5V10.5A4.5 4.5 0 0 1 30.5 6Z" fill="${c[1]}"/>
  <rect x="6" y="26" width="16" height="16" rx="4.5" fill="${c[2]}"/>
  <path d="M30.5 26H37.5A4.5 4.5 0 0 1 42 30.5V32.5A9.5 9.5 0 0 1 32.5 42H30.5A4.5 4.5 0 0 1 26 37.5V30.5A4.5 4.5 0 0 1 30.5 26Z" fill="${c[3]}"/>`;

const COLOURS = ["#4f46e5", "#0d9488", "#f59e0b", "#db2777"]; // CRM, Invoice, Projects, HR
const WHITE = ["#ffffff", "rgba(255,255,255,.78)", "rgba(255,255,255,.62)", "rgba(255,255,255,.9)"];

// App-style icon: the suite's own colour, white tiles
const markIcon = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset=".55" stop-color="#4338ca"/><stop offset="1" stop-color="#312e81"/></linearGradient>
  <radialGradient id="h" cx=".18" cy=".1" r=".9"><stop offset="0" stop-color="#818cf8" stop-opacity=".7"/><stop offset=".6" stop-color="#818cf8" stop-opacity="0"/></radialGradient></defs>
  <rect width="48" height="48" fill="url(#g)"/><rect width="48" height="48" fill="url(#h)"/>
  <g transform="translate(6.5 6.5) scale(.73)">${tiles(WHITE)}</g></svg>`;
// Mark on its own (for light backgrounds): the tiles in the apps' colours
const markColour = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="4 4 40 40">${tiles(COLOURS)}</svg>`;

// Wordmark as outlines
const fB = fontkit.openSync(bold), fS = fontkit.openSync(semi);
function textPath(font, text, size, x, y, fill, tracking = 0) {
  const run = font.layout(text);
  const s = size / font.unitsPerEm;
  let cx = 0, d = "";
  run.glyphs.forEach((g, i) => {
    const p = g.path.scale(s, -s).translate(x + cx, y);
    d += p.toSVG();
    cx += run.positions[i].xAdvance * s + tracking;
  });
  return { svg: `<path d="${d}" fill="${fill}"/>`, width: cx - tracking };
}

function lockup(dark) {
  const ink = dark ? "#ffffff" : "#0f172a", sub = dark ? "#a5b4fc" : "#4f46e5";
  const a = textPath(fB, "DBS Easy", 40, 72, 38, ink, -0.6);
  const b = textPath(fS, "BUSINESS SUITE", 13.5, 73, 60, sub, 2.6);
  const w = Math.ceil(72 + Math.max(a.width, b.width) + 6);
  return { w, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 4}" height="${68 * 4}" viewBox="0 0 ${w} 68">
  <g transform="translate(0 4) scale(1.5)">${tiles(COLOURS)}</g>${a.svg}${b.svg}</svg>` };
}

const files = {
  "suite-mark.svg": markColour(256),
  "suite-icon.svg": markIcon(512),
  "suite-logo.svg": lockup(false).svg,
  "suite-logo-dark.svg": lockup(true).svg,
};
for (const [n, s] of Object.entries(files)) fs.writeFileSync(path.join(out, n), s);

const br = await chromium.launch();
const page = await br.newPage();
async function png(svg, w, h, name, bg = "transparent") {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;background:${bg}">${svg.replace(/width="\d+" height="\d+"/, `width="${w}" height="${h}"`)}</body></html>`);
  await page.screenshot({ path: path.join(out, name), clip: { x: 0, y: 0, width: w, height: h }, omitBackground: bg === "transparent" });
}
for (const s of [192, 512, 180]) await png(markIcon(s), s, s, `suite-${s}.png`);
await png(markColour(512), 512, 512, "suite-mark-512.png");
const L = lockup(false), D = lockup(true);
await png(L.svg, L.w * 4, 68 * 4, "suite-logo.png");
await png(D.svg, D.w * 4, 68 * 4, "suite-logo-dark.png");
await br.close();
console.log("logo written to", out);
