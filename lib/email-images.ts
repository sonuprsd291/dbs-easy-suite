/** Pictures used in marketing emails. They're public by a random name, because every reader's mail app has to load them. */
import fs from "node:fs";
import path from "node:path";
import { createId } from "@paralleldrive/cuid2";
import { UPLOAD_DIR } from "@/lib/db";

const DIR = path.join(UPLOAD_DIR, "email-img");
export const MAX_IMAGE = 2 * 1024 * 1024;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** By the file's own first bytes, never the name it came with */
export function imageType(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (/^GIF8[79]a$/.test(b.toString("latin1", 0, 6))) return "gif";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}
export function saveImage(b: Buffer): string | null {
  const type = imageType(b);
  if (!type) return null;
  fs.mkdirSync(DIR, { recursive: true });
  const name = `${createId()}.${type}`;
  fs.writeFileSync(path.join(DIR, name), b);
  return name;
}
export function readImage(name: string): { data: Buffer; mime: string } | null {
  const m = /^[a-z0-9]{20,40}\.(png|jpg|gif|webp)$/.exec(name);
  if (!m) return null;
  try { return { data: fs.readFileSync(path.join(DIR, name)), mime: MIME[m[1]] }; } catch { return null; }
}
