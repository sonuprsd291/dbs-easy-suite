import fs from "fs";
import path from "path";
import db, { UPLOAD_DIR } from "./db";
import { getWAConfig, META_GRAPH_VERSION } from "./config";
import { replyWindowOpen, sendWhatsAppText, uploadMedia } from "./whatsapp";

const GRAPH = `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/${META_GRAPH_VERSION}`;

export type WaButton = { type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER"; text: string; url?: string; phone?: string };
export type WaHeaderFormat = "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";
export type WaTemplate = {
  id: string; name: string; language: string; status: string; category: string; body: string; vars: number;
  headerFormat: WaHeaderFormat; headerText: string; footer: string; buttons: WaButton[];
  /** Media header only: whether the file is readable, and its last saved name if known. */
  mediaSaved: boolean; mediaName: string | null;
};

const varCount = (body: string) => Math.max(0, ...[...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])));

function cfg() {
  const { wabaId, accessToken } = getWAConfig();
  if (!wabaId || !accessToken) throw Object.assign(new Error("Add your WhatsApp Business Account ID and access token in Settings → WhatsApp first."), { status: 400 });
  return { wabaId, accessToken };
}

async function call(url: string, init: RequestInit) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.error_user_msg || data?.error?.message || `WhatsApp error ${res.status}`);
  return data;
}

// ---- saved header media (one file per template + language) ----
const mediaKey = (name: string, lang: string) => `wa.tplmedia.${name}.${lang}`;
const mediaFile = (name: string, lang: string) => path.join(UPLOAD_DIR, "wa-tpl", `${name}__${lang}`);

export function saveTemplateMedia(name: string, lang: string, buf: Buffer, mime: string, fileName: string) {
  fs.mkdirSync(path.dirname(mediaFile(name, lang)), { recursive: true });
  fs.writeFileSync(mediaFile(name, lang), buf);
  db.settings.set(mediaKey(name, lang), JSON.stringify({ mime, name: fileName }));
  tplCache = null;
}

function mediaMeta(name: string, lang: string): { mime: string; name: string } | null {
  try {
    const meta = JSON.parse(db.settings.get(mediaKey(name, lang)) ?? "null");
    if (!meta || typeof meta.mime !== "string" || !meta.mime || typeof meta.name !== "string" || !meta.name) return null;
    return { mime: meta.mime, name: meta.name };
  } catch { return null; }
}

/** Check availability for the template list without reading each attachment into memory. */
function hasReadableMedia(name: string, lang: string): boolean {
  try {
    const file = mediaFile(name, lang);
    const stat = fs.statSync(file);
    if (!stat.isFile() || !stat.size) return false;
    fs.accessSync(file, fs.constants.R_OK);
    return true;
  } catch { return false; }
}

export function getTemplateMedia(name: string, lang: string): { buf: Buffer; mime: string; name: string } | null {
  const meta = mediaMeta(name, lang);
  if (!meta || !hasReadableMedia(name, lang)) return null;
  try {
    const buf = fs.readFileSync(mediaFile(name, lang));
    return buf.length ? { buf, ...meta } : null;
  } catch { return null; }
}

type RawComp = { type: string; format?: string; text?: string; buttons?: { type: string; text: string; url?: string; phone_number?: string }[] };

let tplCache: { at: number; list: WaTemplate[] } | null = null;

export async function listWaTemplates(): Promise<WaTemplate[]> {
  const { wabaId, accessToken } = cfg();
  const data = await call(`${GRAPH}/${wabaId}/message_templates?fields=name,language,status,category,components&limit=200`, { headers: { Authorization: `Bearer ${accessToken}` } });
  const list = (data.data ?? []).map((t: { id: string; name: string; language: string; status: string; category: string; components?: RawComp[] }): WaTemplate => {
    const c = t.components ?? [];
    const body = c.find((x) => x.type === "BODY")?.text ?? "";
    const h = c.find((x) => x.type === "HEADER");
    const fmt = (h?.format ?? "NONE") as WaHeaderFormat;
    const m = ["IMAGE", "VIDEO", "DOCUMENT"].includes(fmt) ? mediaMeta(t.name, t.language) : null;
    const buttons = (c.find((x) => x.type === "BUTTONS")?.buttons ?? []).map((b): WaButton => ({
      type: b.type === "URL" || b.type === "PHONE_NUMBER" ? b.type : "QUICK_REPLY", text: b.text, url: b.url, phone: b.phone_number,
    }));
    return {
      id: t.id, name: t.name, language: t.language, status: t.status, category: t.category, body, vars: varCount(body),
      headerFormat: fmt, headerText: h?.text ?? "", footer: c.find((x) => x.type === "FOOTER")?.text ?? "", buttons,
      mediaSaved: !!m && hasReadableMedia(t.name, t.language), mediaName: m?.name ?? null,
    };
  });
  tplCache = { at: Date.now(), list };
  return list;
}

async function findTemplate(name: string, language: string): Promise<WaTemplate | null> {
  const fresh = tplCache && Date.now() - tplCache.at < 60000 ? tplCache.list : await listWaTemplates().catch(() => []);
  return fresh.find((x) => x.name === name && x.language === language) ?? null;
}

/** Trim (or pad) values to the number of {{n}} variables the template's body has. Unknown template: all values. */
export async function fitParams(name: string, language: string, values: string[]): Promise<string[]> {
  const tpl = await findTemplate(name, language).catch(() => null);
  if (!tpl) return values;
  const n = Math.max(0, ...Array.from(tpl.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g), (m) => Number(m[1])));
  return Array.from({ length: n }, (_, i) => values[i] ?? "-");
}

/** A template's wording filled with values as plain text, for sending free-form inside the 24-hour window. Null when unknown. */
export async function templatePlainText(name: string, language: string, values: string[]): Promise<string | null> {
  const tpl = await findTemplate(name, language).catch(() => null);
  // A picture/video/file header or tap-to-reply buttons can't be copied into a plain message: keep the template
  if (!tpl || ["IMAGE", "VIDEO", "DOCUMENT"].includes(tpl.headerFormat) || tpl.buttons.some((b) => b.type === "QUICK_REPLY")) return null;
  const fill = (s: string) => s.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => values[Number(n) - 1] || "-");
  const links = tpl.buttons.filter((b) => b.type === "URL" && b.url && !/\{\{/.test(b.url)).map((b) => `${b.text}: ${b.url}`);
  return [tpl.headerFormat === "TEXT" ? fill(tpl.headerText) : "", fill(tpl.body), ...links].filter(Boolean).join("\n\n");
}

/** Automatic sends: free-form text while the customer's 24-hour window is open, the approved template once it has closed. */
export async function sendTemplateOrText(phone: string, t: { name: string; language: string; params: string[] }, leadId: string | undefined, sentBy: string) {
  const plain = replyWindowOpen(phone) ? await templatePlainText(t.name, t.language, t.params) : null;
  if (plain) return sendWhatsAppText(phone, plain, undefined, leadId, sentBy);
  return sendWhatsAppText(phone, `[Template ${t.name}] ${t.params.join(" | ")}`, { ...t, params: await fitParams(t.name, t.language, t.params) }, leadId, sentBy);
}

export const MAX_HEADER_BYTES: Record<string, number> = { IMAGE: 5 * 1024 * 1024, VIDEO: 16 * 1024 * 1024, DOCUMENT: 16 * 1024 * 1024 };

/** Everything needed to send a template: Graph components, the text to show in the chat, and any header file to keep with the message. */
export async function buildTemplateSend(t: { name: string; language: string; params: string[]; document?: { buf: Buffer; name: string } }): Promise<{
  components: unknown[]; text: string; media: { buf: Buffer; mime: string; name: string; kind: "image" | "video" | "document" } | null;
}> {
  const tpl = await findTemplate(t.name, t.language);
  const components: unknown[] = [];
  let media: { buf: Buffer; mime: string; name: string; kind: "image" | "video" | "document" } | null = null;
  if (t.document) {
    // A file made for this message (e.g. this customer's invoice PDF) goes in the template's document header
    const id = await uploadMedia(t.document.buf, "application/pdf", t.document.name);
    components.push({ type: "header", parameters: [{ type: "document", document: { id, filename: t.document.name } }] });
    media = { buf: t.document.buf, mime: "application/pdf", name: t.document.name, kind: "document" };
  } else if (tpl && ["IMAGE", "VIDEO", "DOCUMENT"].includes(tpl.headerFormat)) {
    const saved = getTemplateMedia(t.name, t.language);
    if (!saved) {
      throw new Error(`The ${tpl.headerFormat === "DOCUMENT" ? "PDF" : tpl.headerFormat.toLowerCase()} for ${t.name} (${t.language}) is missing or unreadable. Upload it in Settings → WhatsApp → WhatsApp templates.`);
    }
    const kind = tpl.headerFormat.toLowerCase() as "image" | "video" | "document";
    const id = await uploadMedia(saved.buf, saved.mime, saved.name);
    components.push({ type: "header", parameters: [{ type: kind, [kind]: { id, ...(kind === "document" ? { filename: saved.name } : {}) } }] });
    media = { ...saved, kind };
  }
  if (t.params.length) components.push({ type: "body", parameters: t.params.map((v) => ({ type: "text", text: v || "-" })) });
  const fill = (s: string) => s.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => t.params[Number(n) - 1] ?? "");
  const text = tpl
    ? [tpl.headerFormat === "TEXT" ? tpl.headerText : "", fill(tpl.body), tpl.footer].filter(Boolean).join("\n\n")
    : `[Template ${t.name}] ${t.params.join(" | ")}`;
  return { components, text, media };
}

// ---- creating templates ----
export type NewTemplate = {
  name: string; language: string; category: "MARKETING" | "UTILITY"; body: string; examples: string[];
  header?: { format: "TEXT"; text: string } | { format: "IMAGE" | "VIDEO" | "DOCUMENT"; file: { buf: Buffer; mime: string; name: string } };
  footer?: string; buttons?: WaButton[];
};

async function appId(accessToken: string): Promise<string> {
  const saved = db.settings.get("wa.appId");
  if (saved) return saved;
  const d = await call(`${GRAPH}/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(accessToken)}`, {});
  const id = d?.data?.app_id as string | undefined;
  if (!id) throw new Error("Could not work out your Meta app id to upload the header file.");
  return id;
}

/** Meta's resumable upload: returns the handle a template header example needs. */
async function uploadHeaderExample(accessToken: string, f: { buf: Buffer; mime: string; name: string }): Promise<string> {
  const app = await appId(accessToken);
  const start = await call(`${GRAPH}/${app}/uploads?file_name=${encodeURIComponent(f.name)}&file_length=${f.buf.length}&file_type=${encodeURIComponent(f.mime)}`, {
    method: "POST", headers: { Authorization: `Bearer ${accessToken}` },
  });
  const up = await call(`https://graph.facebook.com/${META_GRAPH_VERSION}/${start.id}`, {
    method: "POST", headers: { Authorization: `OAuth ${accessToken}`, file_offset: "0" }, body: new Uint8Array(f.buf),
  });
  if (!up.h) throw new Error("Meta did not accept the header file.");
  return up.h as string;
}

export async function createWaTemplate(i: NewTemplate) {
  const { wabaId, accessToken } = cfg();
  const vars = varCount(i.body);
  if (!Number.isSafeInteger(vars) || vars > 10) throw Object.assign(new Error("Use template variables from {{1}} through {{10}}."), { status: 400 });
  const components: Record<string, unknown>[] = [];
  if (i.header?.format === "TEXT") components.push({ type: "HEADER", format: "TEXT", text: i.header.text });
  else if (i.header) {
    components.push({ type: "HEADER", format: i.header.format, example: { header_handle: [await uploadHeaderExample(accessToken, i.header.file)] } });
  }
  const body: Record<string, unknown> = { type: "BODY", text: i.body };
  if (vars) body.example = { body_text: [Array.from({ length: vars }, (_, k) => i.examples[k] || "Example")] };
  components.push(body);
  if (i.footer) components.push({ type: "FOOTER", text: i.footer });
  if (i.buttons?.length) {
    components.push({ type: "BUTTONS", buttons: i.buttons.map((b) =>
      b.type === "URL" ? { type: "URL", text: b.text, url: b.url }
      : b.type === "PHONE_NUMBER" ? { type: "PHONE_NUMBER", text: b.text, phone_number: b.phone }
      : { type: "QUICK_REPLY", text: b.text }) });
  }
  const r = await call(`${GRAPH}/${wabaId}/message_templates`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ name: i.name, language: i.language, category: i.category, components }),
  }) as { id: string; status: string };
  if (i.header && i.header.format !== "TEXT") saveTemplateMedia(i.name, i.language, i.header.file.buf, i.header.file.mime, i.header.file.name);
  tplCache = null;
  return r;
}
