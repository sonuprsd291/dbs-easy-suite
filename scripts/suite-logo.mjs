// Draws the DBS Easy Business Suite logo: the mark (a "D" built from app blocks) and the wordmark, with the
// text turned into outlines so the SVG looks the same everywhere. Writes SVGs and PNGs into the output folder.
// node scripts/suite-logo.mjs <plus-jakarta-sans 800 .woff2> <600 .woff2> <out dir>
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { AMBER, AQUA, BLUE, CORAL, WHITE } from "./brand-glyphs.mjs";
const require = createRequire(process.cwd() + "/x.js");
const fontkit = require("fontkit");
const { chromium } = require("playwright");
const [, , bold, semi, out] = process.argv;
fs.mkdirSync(out, { recursive: true });

// The mark: a D whose spine is three separate app blocks, held together as one letter by the big blue curve.
// On a 48 grid: 33 × 36 at (6, 6). Blocks are 10 × 10.5 with gaps of 2.25, and the curve's two arms line up with the
// top and bottom block.
const MARK_W = 33, MARK_CX = 6 + MARK_W / 2;
const block = (fill, y) => `<rect x="6" y="${y}" width="10" height="10.5" rx="3" fill="${fill}"/>`;
const tiles = (c) => `<path fill="${c[0]}" d="M20.75 6H21A18 18 0 0 1 21 42H20.75A2.5 2.5 0 0 1 18.25 39.5V34A2.5 2.5 0 0 1 20.75 31.5H21A7.5 7.5 0 0 0 21 16.5H20.75A2.5 2.5 0 0 1 18.25 14V8.5A2.5 2.5 0 0 1 20.75 6Z"/>
  ${block(c[1], 6)}${block(c[2], 18.75)}${block(c[3], 31.5)}`;

const COLOURS = [BLUE, CORAL, AMBER, AQUA];
const COLOURS_DARK = ["#2F62FF", CORAL, AMBER, AQUA]; // a slightly lighter blue, for dark backgrounds

// App-style icon: white tile, the four-colour D. `k` = size of the D; .8 stays inside Android's round crop.
const markIcon = (size, k = 0.8) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">
  <rect width="48" height="48" fill="${WHITE}"/>
  <g transform="translate(${(24 - MARK_CX * k).toFixed(2)} ${(24 - 24 * k).toFixed(2)}) scale(${k})">${tiles(COLOURS)}</g></svg>`;
// Mark on its own (for light backgrounds): four colours
const markColour = (size, c = COLOURS) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${MARK_CX - 20.25} 3.75 40.5 40.5">${tiles(c)}</svg>`;

// Wordmark as outlines, measured from the real glyph shapes (ink box), not the font's advance widths
const fB = fontkit.openSync(bold), fS = fontkit.openSync(semi);
function textPath(font, text, size, tracking = 0) {
  const run = font.layout(text);
  const k = size / font.unitsPerEm;
  let cx = 0, d = "";
  const box = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
  run.glyphs.forEach((g, i) => {
    const p = g.path.scale(k, -k).translate(cx, 0);
    d += p.toSVG();
    const b = p.bbox;
    if (isFinite(b.minX)) { box.x1 = Math.min(box.x1, b.minX); box.x2 = Math.max(box.x2, b.maxX); box.y1 = Math.min(box.y1, b.minY); box.y2 = Math.max(box.y2, b.maxY); }
    cx += run.positions[i].xAdvance * k + tracking;
  });
  return { d, box, cap: font.capHeight * k };
}

/*
 * Lockup construction (all from one unit, "s" = 9/36 of the mark's height):
 * - Mark height = text block height: top of the "DBS Easy" capitals to the baseline of "BUSINESS SUITE".
 * - Gap between mark and text = 0.75 s; gap between the two lines = 1.3 × the subtitle's cap height.
 * - Both lines start on the same ink edge; the subtitle is tracked out to end on the same edge as "DBS Easy".
 * - Clear space = s on every side; the viewBox is cut to that, so the logo centres correctly wherever it is placed.
 */
function lockup(dark) {
  const ink = dark ? "#ffffff" : "#0f172a", sub = dark ? "#A9BBFF" : BLUE;
  const t1 = textPath(fB, "DBS Easy", 40, -0.6);
  const base2 = textPath(fS, "BUSINESS SUITE", 13, 0);
  const C1 = -t1.box.y1;                                 // cap top of line 1 above its baseline (ink)
  const C2 = -base2.box.y1;                              // cap height of line 2 (ink)
  const H = C1 + 1.3 * C2 + C2;                          // mark height = text block
  const scale = H / 36, s = 9 * scale;                   // D is 36 units tall
  const w1 = t1.box.x2 - t1.box.x1;
  const n = "BUSINESS SUITE".length - 1;
  const track = (w1 - (base2.box.x2 - base2.box.x1)) / n; // spread line 2 to line 1's width
  const t2 = textPath(fS, "BUSINESS SUITE", 13, track);
  const pad = s, markW = MARK_W * scale, gap = 0.75 * s;
  const tx = pad + markW + gap;
  const y1 = pad + C1, y2 = pad + H;
  const W = tx + w1 + pad, Ht = pad + H + pad;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${(W * 4).toFixed(0)}" height="${(Ht * 4).toFixed(0)}" viewBox="0 0 ${W.toFixed(2)} ${Ht.toFixed(2)}">
  <g transform="translate(${(pad - 6 * scale).toFixed(3)} ${(pad - 6 * scale).toFixed(3)}) scale(${scale.toFixed(4)})">${tiles(dark ? COLOURS_DARK : COLOURS)}</g>
  <path transform="translate(${(tx - t1.box.x1).toFixed(3)} ${y1.toFixed(3)})" d="${t1.d}" fill="${ink}"/>
  <path transform="translate(${(tx - t2.box.x1).toFixed(3)} ${y2.toFixed(3)})" d="${t2.d}" fill="${sub}"/></svg>`;
  // the y of "Easy" must not run into line 2
  if (y1 + t1.box.y2 > y2 - C2 - 1) throw new Error("descender touches the second line");
  return { w: W, h: Ht, svg };
}

const files = {
  "suite-mark.svg": markColour(256),
  "suite-mark-dark.svg": markColour(256, COLOURS_DARK),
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
await png(L.svg, Math.round(L.w * 4), Math.round(L.h * 4), "suite-logo.png");
await png(D.svg, Math.round(D.w * 4), Math.round(D.h * 4), "suite-logo-dark.png");
// Tab icon (public/default-favicon.ico): the mark alone, no tile, filling the whole square so it's as big as it can be.
// Blocks and gaps sit on whole pixels (16 px has its own grid) to stay sharp. The lighter blue shows on dark and light tabs.
const tabIcon = (size) => {
  const [b, coral, amber, aqua] = COLOURS_DARK, small = size === 16;
  const shapes = small
    ? [[0, 5], [6, 4], [11, 5]].map(([y, h], i) => `<rect x="0" y="${y}" width="5" height="${h}" rx="1.2" fill="${[coral, amber, aqua][i]}"/>`).join("")
      + `<path fill="${b}" d="M7 0H8A8 8 0 0 1 8 16H7A1 1 0 0 1 6 15V12A1 1 0 0 1 7 11H8A3 3 0 0 0 8 5H7A1 1 0 0 1 6 4V1A1 1 0 0 1 7 0Z"/>`
    : [[0, 9], [11, 10], [23, 9]].map(([y, h], i) => `<rect x="1" y="${y}" width="9" height="${h}" rx="2.4" fill="${[coral, amber, aqua][i]}"/>`).join("")
      + `<path fill="${b}" d="M14 0H15A16 16 0 0 1 15 32H14A2 2 0 0 1 12 30V25A2 2 0 0 1 14 23H15A7 7 0 0 0 15 9H14A2 2 0 0 1 12 7V2A2 2 0 0 1 14 0Z"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${small ? "16 16" : "32 32"}">${shapes}</svg>`;
};
const ico = [];
for (const s of [16, 32, 48, 64]) {
  await png(tabIcon(s), s, s, `.fav-${s}.png`);
  ico.push([s, fs.readFileSync(path.join(out, `.fav-${s}.png`))]);
  fs.unlinkSync(path.join(out, `.fav-${s}.png`));
}
const head = Buffer.alloc(6 + 16 * ico.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(ico.length, 4);
let at = head.length;
ico.forEach(([s, b], i) => {
  const o = 6 + 16 * i;
  head[o] = s; head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12);
  at += b.length;
});
fs.writeFileSync(path.join(out, "default-favicon.ico"), Buffer.concat([head, ...ico.map(([, b]) => b)]));
await br.close();
console.log("logo written to", out);
