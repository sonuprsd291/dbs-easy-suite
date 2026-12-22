/**
 * HTML written or pasted in the inbox, made safe to send and to show again in the app:
 * no scripts, embeds, forms or event handlers, no javascript: links. A full pasted document
 * keeps its <style> blocks and body; the <html>/<head> wrapper goes, since it is placed inside our email.
 */
const DROP_WITH_CONTENT = /<(script|iframe|object|embed|noscript|template|svg|math|frameset|applet|title)\b[\s\S]*?<\/\1\s*>/gi;
const DROP_TAG = /<\/?(script|iframe|object|embed|noscript|template|svg|math|frameset|frame|applet|form|input|select|option|textarea|button|base|link|meta|html|head|body|title|!doctype)\b[^>]*>/gi;

export function cleanOutgoingHtml(input: string): string {
  let h = String(input ?? "");
  // A designed email pasted whole: keep its styles and the body
  const styles = (h.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi) ?? []).join("");
  const body = /<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i.exec(h);
  if (body) h = styles + body[1];
  h = h.replace(/<!--[\s\S]*?-->/g, "")
    .replace(DROP_WITH_CONTENT, "")
    .replace(DROP_TAG, "")
    // on…= handlers, quoted or not
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    // script URLs in links, pictures and styles
    .replace(/\s(href|src|action|formaction|background|xlink:href)\s*=\s*("|')?\s*(?:javascript|vbscript|data:(?!image\/(?:png|jpe?g|gif|webp);))[^"'>\s]*("|')?/gi, ' $1="#"')
    .replace(/expression\s*\(|url\s*\(\s*['"]?\s*javascript:/gi, "x(");
  return h.trim();
}

/** True when the HTML has something to read or see, not only empty tags (an empty editor leaves "<br>"). */
export const htmlHasContent = (h: string) => /<img\b/i.test(h) || h.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, "").replace(/&nbsp;|\s/g, "").length > 0;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Typed text → simple HTML (paragraphs, line breaks, links). Same shape the server gives typed replies. */
export function plainToHtml(t: string) {
  if (!t.trim()) return "";
  return esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}
