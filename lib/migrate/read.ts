/**
 * Read the files other accounting software exports: CSV/TSV, Excel (.xlsx) and Tally XML.
 * No extra packages: .xlsx is a zip of XML parts, read with Node's own zlib.
 */
import zlib from "zlib";

export type Sheet = { name: string; rows: string[][] };
export type TallyLedger = {
  name: string; parent: string; opening: number | null; gstin: string; pan: string; email: string; phone: string;
  address: string; state: string; pincode: string; bills: { name: string; date: string; amount: number; creditDays: number | null }[];
};
export type TallyData = { groups: { name: string; parent: string }[]; ledgers: TallyLedger[]; tb: { name: string; debit: number; credit: number }[] };
export type ReadResult = { kind: "table"; sheets: Sheet[] } | { kind: "tally"; tally: TallyData };

const MAX_ROWS = 50_000;

/** Bytes → text, honouring UTF-16 (Tally exports XML as UTF-16 by default) and UTF-8 BOMs. */
export function decodeText(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf[0] === 0xfe && buf[1] === 0xff) { const b = Buffer.from(buf.subarray(2)); b.swap16(); return b.toString("utf16le"); }
  // UTF-16 without a BOM: every other byte is zero
  if (buf.length > 4 && buf[1] === 0 && buf[3] === 0) return buf.toString("utf16le");
  const s = buf.toString("utf8");
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

// ── CSV ──────────────────────────────────────────────────────────────────────

export function parseCsv(text: string): string[][] {
  const first = text.slice(0, 5000).split(/\r?\n/).slice(0, 5).join("\n");
  const count = (c: string) => (first.match(new RegExp(c === "|" ? "\\|" : c, "g")) ?? []).length;
  const delim = ["\t", ";", "|"].reduce((best, c) => (count(c) > count(best) ? c : best), ",");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
      if (rows.length > MAX_ROWS) break;
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim()));
}

// ── XLSX ─────────────────────────────────────────────────────────────────────

/** Most a workbook may unpack to, and how many parts we read: guards against zip bombs. */
const UNZIP_TOTAL = 150 * 1024 * 1024, UNZIP_PART = 80 * 1024 * 1024, UNZIP_FILES = 60;
const BAD_ZIP = "This Excel file looks damaged. Open it in Excel and save it again, or export as CSV.";

/** The files inside a zip (only the ones we ask for). */
function unzip(buf: Buffer, want: (name: string) => boolean): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let budget = UNZIP_TOTAL;
  // End of central directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70_000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This doesn't look like an Excel (.xlsx) file.");
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    if (!want(name) || out.has(name)) continue;
    if (out.size >= UNZIP_FILES) throw new Error("This workbook has too many sheets. Save the sheets you need as a smaller file.");
    if (local + 30 > buf.length) throw new Error(BAD_ZIP);
    const lnlen = buf.readUInt16LE(local + 26), lelen = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + lnlen + lelen, local + 30 + lnlen + lelen + csize);
    let part: Buffer;
    try { part = method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data, { maxOutputLength: Math.min(UNZIP_PART, budget) }); }
    catch (e) { throw new Error((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "This workbook is too large. Split it, or export the sheets you need as CSV." : BAD_ZIP); }
    budget -= part.length;
    if (budget <= 0) throw new Error("This workbook is too large. Split it, or export the sheets you need as CSV.");
    out.set(name, part);
  }
  return out;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const unxml = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);

const colIndex = (ref: string) => { let n = 0; for (const c of ref.replace(/\d+/g, "")) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };
/** Columns read from a sheet (more than any export needs; stops a crafted cell reference from filling memory). */
const MAX_COLS = 500;

/**
 * Each <name …>…</name> in order, found with indexOf: no regex backtracking, so a huge or broken file
 * (an opening tag that never closes) can't stall the server. Tags are matched in the case given.
 */
export function* blocks(text: string, name: string): Generator<{ attrs: string; body: string }> {
  const open = `<${name}`, close = `</${name}>`;
  let i = 0;
  while ((i = text.indexOf(open, i)) >= 0) {
    const nx = text[i + open.length];
    if (nx !== ">" && nx !== "/" && nx !== " " && nx !== "\t" && nx !== "\n" && nx !== "\r") { i += open.length; continue; }
    const gt = text.indexOf(">", i);
    if (gt < 0) return;
    if (text[gt - 1] === "/") { yield { attrs: text.slice(i + open.length, gt - 1), body: "" }; i = gt + 1; continue; }
    const end = text.indexOf(close, gt);
    if (end < 0) return;
    yield { attrs: text.slice(i + open.length, gt), body: text.slice(gt + 1, end) };
    i = end + close.length;
  }
}
const first = (text: string, name: string) => { for (const b of blocks(text, name)) return b; return null; };

/** Excel's day number → yyyy-mm-dd. */
export const excelDate = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10);

export function readXlsx(buf: Buffer): Sheet[] {
  const files = unzip(buf, (n) => /^xl\/(sharedStrings|workbook|styles)\.xml$|^xl\/worksheets\/sheet\d+\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(n));
  const strings: string[] = [];
  const ss = files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  for (const si of blocks(ss, "si")) strings.push(unxml([...blocks(si.body, "t")].map((t) => t.body).join("")));
  // Which number formats are dates
  const styles = files.get("xl/styles.xml")?.toString("utf8") ?? "";
  const custom = new Map([...styles.matchAll(/<numFmt [^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
  const dateStyle = [...xfs.matchAll(/<xf [^>]*?numFmtId="(\d+)"/g)].map((m) => {
    const id = Number(m[1]);
    return (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dy]/i.test((custom.get(id) ?? "").replace(/\[[^\]]*\]|"[^"]*"/g, ""));
  });
  // Sheet names, in workbook order
  const wb = files.get("xl/workbook.xml")?.toString("utf8") ?? "";
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  const attr = (tagText: string, a: string) => new RegExp(`\\s${a}="([^"]*)"`).exec(tagText)?.[1] ?? "";
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id"), attr(m[0], "Target").replace(/^\/?(xl\/)?/, "xl/")]));
  const order = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: unxml(attr(m[0], "name")), file: target.get(attr(m[0], "r:id")) ?? "" })).filter((x) => x.file);
  const sheetFiles = order.length ? order : [...files.keys()].filter((k) => k.startsWith("xl/worksheets/")).sort().map((f, i) => ({ name: `Sheet${i + 1}`, file: f }));
  const out: Sheet[] = [];
  for (const { name, file } of sheetFiles) {
    const xml = files.get(file)?.toString("utf8");
    if (!xml) continue;
    const rows: string[][] = [];
    for (const r of blocks(xml, "row")) {
      const row: string[] = [];
      if (r.body.length > 2_000_000) continue; // no real row is this big
      for (const c of r.body.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], body = c[2] ?? "";
        const ref = /r="([A-Z]{1,3}\d+)"/.exec(attrs)?.[1];
        const t = /t="(\w+)"/.exec(attrs)?.[1];
        const s = Number(/s="(\d+)"/.exec(attrs)?.[1] ?? -1);
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val = "";
        if (t === "s") val = strings[Number(v)] ?? "";
        else if (t === "inlineStr") val = unxml([...blocks(body, "t")].map((x) => x.body).join(""));
        else if (v !== undefined) {
          val = unxml(v);
          if (t !== "str" && t !== "b" && t !== "e" && dateStyle[s] && /^\d+(\.\d+)?$/.test(val) && Number(val) > 59 && Number(val) < 80000) val = excelDate(Number(val));
        }
        const i = ref ? colIndex(ref) : row.length;
        if (i >= MAX_COLS) continue;
        while (row.length < i) row.push("");
        row[i] = val.trim();
      }
      rows.push(row);
      if (rows.length > MAX_ROWS) break;
    }
    out.push({ name, rows });
  }
  return out;
}

// ── Tally XML ────────────────────────────────────────────────────────────────

const tag = (xml: string, t: string) => unxml(first(xml, t)?.body.trim() ?? "");
const tallyAmt = (s: string) => { const n = Number(s.replace(/[^\d.\-]/g, "")); return s.trim() && Number.isFinite(n) ? Math.round(n * 100) : null; };
const tallyDate = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : "");

/**
 * Masters export (Gateway of Tally → Export → Masters, XML): groups and ledgers with parent group,
 * opening balance (Tally writes debits as negative), GSTIN, PAN, address and bill-wise openings.
 * Also reads a Trial Balance exported as XML.
 */
export function readTallyXml(text: string): TallyData {
  const groups: TallyData["groups"] = [];
  for (const m of blocks(text, "GROUP")) {
    const name = unxml(/NAME="([^"]*)"/i.exec(m.attrs)?.[1] ?? "") || tag(m.body, "NAME");
    if (name) groups.push({ name, parent: tag(m.body, "PARENT") });
  }
  const ledgers: TallyLedger[] = [];
  for (const m of blocks(text, "LEDGER")) {
    const body = m.body;
    const name = unxml(/NAME="([^"]*)"/i.exec(m.attrs)?.[1] ?? "") || tag(first(body, "NAME.LIST")?.body || body, "NAME");
    if (!name) continue;
    const addr = [...blocks(first(body, "ADDRESS.LIST")?.body ?? "", "ADDRESS")].map((a) => unxml(a.body.trim())).filter(Boolean).join(", ");
    const bills = [...blocks(body, "BILLALLOCATIONS.LIST")].map((b) => {
      const cp = tag(b.body, "BILLCREDITPERIOD");
      return { name: tag(b.body, "NAME"), date: tallyDate(tag(b.body, "BILLDATE")), amount: tallyAmt(tag(b.body, "OPENINGBALANCE")) ?? 0, creditDays: /\d+/.test(cp) ? Number(/\d+/.exec(cp)![0]) : null };
    }).filter((b) => b.name && b.amount);
    const gstReg = first(body, "LEDGSTREGDETAILS.LIST")?.body ?? "";
    ledgers.push({
      name, parent: tag(body, "PARENT"), opening: tallyAmt(tag(body, "OPENINGBALANCE")),
      gstin: (tag(body, "PARTYGSTIN") || tag(gstReg, "GSTIN") || tag(body, "GSTIN")).toUpperCase(),
      pan: tag(body, "INCOMETAXNUMBER").toUpperCase(), email: tag(body, "EMAIL"),
      phone: tag(body, "LEDGERMOBILE") || tag(body, "LEDGERPHONE"), address: addr,
      state: tag(body, "LEDSTATENAME") || tag(body, "STATENAME") || tag(first(body, "LEDMAILINGDETAILS.LIST")?.body ?? "", "STATE"),
      pincode: tag(body, "PINCODE") || tag(first(body, "LEDMAILINGDETAILS.LIST")?.body ?? "", "PINCODE"), bills,
    });
  }
  // Trial Balance as XML: DSPACCNAME/DSPDISPNAME followed by DSPACCINFO with closing Dr/Cr
  const tb: TallyData["tb"] = [];
  // Each DSPACCNAME is paired with the DSPACCINFO that follows it
  const names = [...blocks(text, "DSPACCNAME")], infos = [...blocks(text, "DSPACCINFO")];
  names.forEach((n, k) => {
    const info = infos[k]?.body ?? "";
    const name = tag(n.body, "DSPDISPNAME");
    const dr = tallyAmt(tag(info, "DSPCLDRAMTA")) ?? 0, cr = tallyAmt(tag(info, "DSPCLCRAMTA")) ?? 0;
    if (name) tb.push({ name, debit: Math.abs(dr), credit: Math.abs(cr) });
  });
  return { groups, ledgers, tb };
}

/** Read one uploaded file into tables, or Tally's structured masters. */
export function readFile(name: string, buf: Buffer): ReadResult {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "xls") throw new Error(`${name}: old Excel (.xls) files can't be read. Open it in Excel and save as .xlsx or CSV.`);
  if (ext === "xlsx" || (buf[0] === 0x50 && buf[1] === 0x4b)) return { kind: "table", sheets: readXlsx(buf).filter((s) => s.rows.some((r) => r.some(Boolean))) };
  const text = decodeText(buf);
  if (ext === "xml" || /^\s*<(\?xml|ENVELOPE)/i.test(text)) {
    const t = readTallyXml(text);
    if (!t.ledgers.length && !t.groups.length && !t.tb.length) throw new Error(`${name}: no Tally ledgers or groups found in this XML.`);
    return { kind: "tally", tally: t };
  }
  if (ext === "json") throw new Error(`${name}: JSON files aren't supported. Export as CSV or Excel.`);
  return { kind: "table", sheets: [{ name, rows: parseCsv(text) }] };
}
