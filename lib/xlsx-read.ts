/**
 * Minimal spreadsheet reader: .xlsx (zip + XML, values only) and .csv. No dependency.
 * Returns each sheet as rows of cells (string | number | null). Dates come back as Excel serial numbers;
 * use excelDate() to turn one into YYYY-MM-DD.
 */
import zlib from "zlib";

// Hard limits so a small crafted file can't inflate into gigabytes or allocate huge sparse arrays
const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const MAX_ENTRIES = 500;
const MAX_COLS = 2000;
const MAX_ROWS = 200_000;

export type Cell = string | number | null;
export type Sheet = { name: string; rows: Cell[][] };

function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  // End of central directory: scan back from the end for its signature
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Not an Excel file");
  const count = Math.min(buf.readUInt16LE(eocd + 10), MAX_ENTRIES);
  let p = buf.readUInt32LE(eocd + 16);
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    p += 46 + nameLen + extra + comment;
    const lStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(lStart, lStart + csize);
    if (!/\.(xml|rels)$/.test(name)) continue;
    const content = method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES }) : Buffer.from(data);
    total += content.length;
    if (total > MAX_TOTAL_BYTES) throw new Error("This spreadsheet is too large");
    out.set(name, content);
  }
  return out;
}

const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, "&");
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join("");
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

export function readXlsx(buf: Buffer): Sheet[] {
  const files = unzip(buf);
  const wb = files.get("xl/workbook.xml")?.toString("utf8");
  if (!wb) throw new Error("Not an Excel file");
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1] ?? "", /Target="([^"]+)"/.exec(m[0])?.[1] ?? ""]));
  const shared = [...(files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const sheets: Sheet[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*\/?>/g)) {
    const name = unesc(/name="([^"]*)"/.exec(m[0])?.[1] ?? "");
    const rid = /r:id="([^"]+)"/.exec(m[0])?.[1] ?? "";
    let t = target.get(rid) ?? "";
    t = t.startsWith("/") ? t.slice(1) : `xl/${t}`;
    const xml = files.get(t)?.toString("utf8");
    if (!xml) continue;
    const rows: Cell[][] = [];
    for (const r of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rn = Number(/\br="(\d+)"/.exec(r[1])?.[1] ?? rows.length + 1) - 1;
      if (!(rn >= 0 && rn < MAX_ROWS)) break;
      const row: Cell[] = [];
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], body = c[2] ?? "";
        const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val: Cell = null;
        if (type === "s" && v !== undefined) val = shared[Number(v)] ?? null;
        else if (type === "inlineStr") val = texts(body);
        else if (type === "str" || type === "e") val = v !== undefined ? unesc(v) : null;
        else if (type === "b") val = v === "1" ? "TRUE" : "FALSE";
        else if (v !== undefined) val = Number.isFinite(Number(v)) ? Number(v) : unesc(v);
        if (typeof val === "string" && val.startsWith("#")) val = null; // #VALUE!, #REF!…
        const col = ref ? colIndex(ref) : row.length;
        if (col < 0 || col >= MAX_COLS) continue;
        row[col] = val;
      }
      rows[rn] = Array.from(row, (x) => x ?? null);
    }
    sheets.push({ name, rows: Array.from(rows, (x) => x ?? []) });
  }
  return sheets;
}

export function readCsv(text: string, name = "Sheet1"): Sheet[] {
  const rows: Cell[][] = [];
  let row: Cell[] = [], cur = "", q = false;
  const push = () => { const t = cur.trim(); row.push(t === "" ? null : /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t); cur = ""; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ",") push();
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; push(); rows.push(row); row = []; }
    else cur += ch;
  }
  if (cur || row.length) { push(); rows.push(row); }
  return [{ name, rows }];
}

export function readSpreadsheet(buf: Buffer, filename: string): Sheet[] {
  if (/\.csv$/i.test(filename)) return readCsv(buf.toString("utf8").replace(/^﻿/, ""), filename.replace(/\.csv$/i, ""));
  return readXlsx(buf);
}

/** Excel serial day → YYYY-MM-DD (1900 date system) */
export const excelDate = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10);
