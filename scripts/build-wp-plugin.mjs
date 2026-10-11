// Packages integrations/wordpress/crm-lead-sync into:
//   public/downloads/crm-lead-sync.zip        (served by the CRM, gitignored)
//   integrations/wordpress/crm-lead-sync.zip  (committed, downloadable from GitHub)
// No dependencies: writes a plain, reproducible "stored" zip. Runs before dev and build.
import fs from "fs";
import path from "path";

const SRC = path.join(process.cwd(), "integrations/wordpress/crm-lead-sync");
const OUT_DIR = path.join(process.cwd(), "public/downloads");
const OUT = path.join(OUT_DIR, "crm-lead-sync.zip");
const ROOT = "crm-lead-sync";

const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const files = walk(SRC).sort();
const local = [];
const central = [];
let offset = 0;
// Fixed DOS date/time so the zip is reproducible
const dosTime = 0, dosDate = (2026 - 1980) << 9 | 1 << 5 | 1;

for (const file of files) {
  const name = Buffer.from(`${ROOT}/${path.relative(SRC, file).split(path.sep).join("/")}`);
  const data = fs.readFileSync(file);
  const crc = crc32(data);
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
  h.writeUInt16LE(dosTime, 10); h.writeUInt16LE(dosDate, 12); h.writeUInt32LE(crc, 14);
  h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
  local.push(h, name, data);

  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
  c.writeUInt16LE(dosTime, 12); c.writeUInt16LE(dosDate, 14); c.writeUInt32LE(crc, 16);
  c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28);
  c.writeUInt32LE(offset, 42);
  central.push(c, name);
  offset += h.length + name.length + data.length;
}

const cd = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);

const zip = Buffer.concat([...local, cd, end]);
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, zip);
const REPO_COPY = path.join(process.cwd(), "integrations/wordpress/crm-lead-sync.zip");
// Only rewrite the committed copy when the contents actually changed
if (!fs.existsSync(REPO_COPY) || !fs.readFileSync(REPO_COPY).equals(zip)) fs.writeFileSync(REPO_COPY, zip);
console.log(`✓ WordPress plugin packaged: crm-lead-sync.zip (${files.length} files)`);
