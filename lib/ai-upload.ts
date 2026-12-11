import type { NextRequest } from "next/server";
import type { AiFile } from "@/lib/ai";

const OK = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;

/** The photo or PDF sent as multipart "file" for the AI to read, or an error to show. */
export async function readAiUpload(req: NextRequest, maxMb = 10): Promise<{ file: AiFile } | { error: string }> {
  const form = await req.formData().catch(() => null);
  const f = form?.get("file");
  if (!f || typeof f === "string") return { error: "Choose a photo or PDF" };
  if (f.size > maxMb * 1024 * 1024) return { error: `Files can be up to ${maxMb} MB` };
  if (!OK.test(f.type)) return { error: "Photos (JPG, PNG, HEIC) or PDF only" };
  return { file: { mime: f.type, data: Buffer.from(await f.arrayBuffer()) } };
}

export const str = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : typeof v === "number" ? String(v) : "");
export const num = (v: unknown) => { const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[₹,\s]/g, "")); return Number.isFinite(n) ? n : 0; };
