/**
 * Emails built from blocks. The design travels inside the email body itself, as a comment in front of the HTML it
 * makes, so campaigns, templates and automated emails need nothing extra to store it. The comment never leaves the
 * app: stripDesign() runs before sending. Browser-safe.
 */
export type Align = "left" | "center";
export type Product = { image: string; title: string; text: string; button: string; url: string };
export type Block = { id: string } & (
  | { type: "heading"; text: string; align: Align }
  | { type: "text"; text: string; align: Align }
  | { type: "button"; text: string; url: string; align: Align }
  | { type: "image"; src: string; alt: string; url: string }
  | { type: "products"; items: Product[] }
  | { type: "divider" }
  | { type: "space" }
);
export type BlockType = Block["type"];
export type Design = { accent: string; blocks: Block[] };

export const ACCENT = "#4f46e5";
const MAX_BLOCKS = 60;
const MARK = /^\s*<!--dbs:([A-Za-z0-9+/=]*)-->/;

export const blockId = () => Math.random().toString(36).slice(2, 10);
export const emptyProduct = (): Product => ({ image: "", title: "", text: "", button: "View", url: "" });
export function newBlock(type: BlockType): Block {
  const id = blockId();
  switch (type) {
    case "heading": return { id, type, text: "", align: "left" };
    case "text": return { id, type, text: "", align: "left" };
    case "button": return { id, type, text: "Find out more", url: "", align: "left" };
    case "image": return { id, type, src: "", alt: "", url: "" };
    case "products": return { id, type, items: [emptyProduct(), emptyProduct()] };
    default: return { id, type };
  }
}

// ── HTML ─────────────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A link that's safe to put in an email, or "" when there isn't a usable one. "shop.in/sale" gets its https:// */
export function safeUrl(u: string): string {
  const s = (u ?? "").trim();
  if (/^\{\{\s*[a-z_]+\s*\}\}$/i.test(s) || /^(https?:\/\/|mailto:|tel:)[^\s"'<>]+$/i.test(s)) return s;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^\s"'<>]*)?$/i.test(s) ? `https://${s}` : "";
}
const safeImage = (u: string) => (/^https?:\/\/[^\s"'<>]+$/i.test((u ?? "").trim()) ? u.trim() : "");
/** Typed text: **bold**, links and line breaks */
function inline(t: string, accent: string) {
  const a = (href: string) => `<a href="${href}" style="color:${accent}">${href}</a>`;
  return esc(t).replace(/https?:\/\/[^\s<]*[^\s<.,;:!?)]/g, a).replace(/\{\{\s*invoice_link\s*\}\}/gi, a)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");
}
/** Black or white, whichever reads better on this colour */
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? "#111827" : "#ffffff";
}
const buttonHtml = (text: string, url: string, accent: string, small = false) =>
  `<a href="${esc(url)}" style="display:inline-block;background-color:${accent};color:${inkOn(accent)};padding:${small ? "8px 14px" : "12px 22px"};border-radius:8px;text-decoration:none;font-weight:600;font-size:${small ? 14 : 16}px;line-height:1.3">${esc(text)}</a>`;
const imageHtml = (src: string, alt: string, url: string) => {
  const img = `<img src="${esc(src)}" alt="${esc(alt)}" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:8px">`;
  return url ? `<a href="${esc(url)}">${img}</a>` : img;
};

/** One block's HTML. Unfinished pieces (a button without a link, a picture not chosen yet) give "", so they're never sent. */
export function blockHtml(b: Block, accent: string): string {
  switch (b.type) {
    case "heading": return b.text.trim() ? `<h2 style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:24px;line-height:1.3;font-weight:700;color:#111827;text-align:${b.align}">${inline(b.text, accent)}</h2>` : "";
    case "text": return b.text.trim() ? b.text.trim().split(/\n{2,}/).map((p, i) => `<p style="margin:${i ? "12px" : "0"} 0 0;font-size:16px;line-height:1.6;color:#374151;text-align:${b.align}">${inline(p, accent)}</p>`).join("") : "";
    case "button": { const url = safeUrl(b.url); return url && b.text.trim() ? `<p style="margin:0;text-align:${b.align}">${buttonHtml(b.text, url, accent)}</p>` : ""; }
    case "image": { const src = safeImage(b.src); return src ? imageHtml(src, b.alt, safeUrl(b.url)) : ""; }
    case "products": {
      const cell = (p: Product, side: string) => {
        const src = safeImage(p.image), url = safeUrl(p.url);
        return `<td width="50%" valign="top" style="width:50%;vertical-align:top;padding-${side}:8px">${src ? imageHtml(src, p.title, url) : ""}${p.title.trim() ? `<p style="margin:10px 0 0;font-size:16px;line-height:1.4;font-weight:700;color:#111827">${inline(p.title, accent)}</p>` : ""}${p.text.trim() ? `<p style="margin:4px 0 0;font-size:14px;line-height:1.5;color:#374151">${inline(p.text, accent)}</p>` : ""}${url && p.button.trim() ? `<p style="margin:10px 0 0">${buttonHtml(p.button, url, accent, true)}</p>` : ""}</td>`;
      };
      if (!b.items.some((p) => p.title.trim() || p.text.trim() || safeImage(p.image))) return "";
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%"><tr>${cell(b.items[0], "right")}${cell(b.items[1], "left")}</tr></table>`;
    }
    case "divider": return `<div style="border-top:1px solid #e5e7eb;font-size:0;line-height:0">&nbsp;</div>`;
    case "space": return `<div style="height:16px;font-size:0;line-height:0">&nbsp;</div>`;
  }
}

const toB64 = (s: string) => { let bin = ""; for (const x of new TextEncoder().encode(s)) bin += String.fromCharCode(x); return btoa(bin); };
const fromB64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

/** The email body for a design: the design itself, then its HTML */
export function designToBody(d: Design): string {
  const rows = d.blocks.map((b) => blockHtml(b, d.accent)).filter(Boolean).map((h) => `<tr><td style="padding:0 0 18px">${h}</td></tr>`).join("");
  return `<!--dbs:${toB64(JSON.stringify(d))}--><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">${rows}</table>`;
}
export const stripDesign = (body: string) => body.replace(MARK, "");

// ── reading a design back ────────────────────────────────────────────────────

const s = (v: unknown, max = 5000) => (typeof v === "string" ? v.slice(0, max) : "");
const align = (v: unknown): Align => (v === "center" ? "center" : "left");
function cleanBlock(v: unknown): Block | null {
  const o = (v ?? {}) as Record<string, unknown>, id = s(o.id, 20) || blockId();
  switch (o.type) {
    case "heading": case "text": return { id, type: o.type, text: s(o.text), align: align(o.align) };
    case "button": return { id, type: "button", text: s(o.text, 100), url: s(o.url, 2000), align: align(o.align) };
    case "image": return { id, type: "image", src: s(o.src, 2000), alt: s(o.alt, 300), url: s(o.url, 2000) };
    case "products": {
      const items = (Array.isArray(o.items) ? o.items : []).slice(0, 2).map((x) => { const p = (x ?? {}) as Record<string, unknown>; return { image: s(p.image, 2000), title: s(p.title, 200), text: s(p.text, 600), button: s(p.button, 60), url: s(p.url, 2000) }; });
      while (items.length < 2) items.push(emptyProduct());
      return { id, type: "products", items };
    }
    case "divider": case "space": return { id, type: o.type };
    default: return null;
  }
}
/** The design inside a body, or null when it was written as text or HTML */
export function bodyToDesign(body: string): Design | null {
  const m = MARK.exec(body ?? "");
  if (!m) return null;
  try {
    const d = JSON.parse(fromB64(m[1])) as { accent?: unknown; blocks?: unknown };
    if (!Array.isArray(d.blocks)) return null;
    return { accent: typeof d.accent === "string" && /^#[0-9a-f]{6}$/i.test(d.accent) ? d.accent : ACCENT, blocks: d.blocks.slice(0, MAX_BLOCKS).map(cleanBlock).filter((b) => b !== null) };
  } catch { return null; }
}

/** The first [[thing to fill in]] left over from a ready-made template, so it can't be sent by mistake */
export const unfilled = (...parts: string[]) => parts.map((p) => /\[\[[^\]]{1,80}\]\]/.exec(stripDesign(p))?.[0]).find(Boolean) ?? null;
