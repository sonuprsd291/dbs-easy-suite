/**
 * Split an email into what was newly written and the history it quotes, so a conversation reads like a chat.
 * Covers Gmail, Outlook (web and desktop), Apple Mail, Yahoo, Proton, Thunderbird, Zoho and our own replies.
 * Nothing is lost: when the cut would leave nothing (a bare forward, a quote-only mail) the original is kept.
 */

// "On Tue, 9 Dec 2026 at 10:02, Name <a@b.com> wrote:" and its common translations
const WROTE = /^\s*(?:on|am|le|el|il|op|em|w dniu|den)\b[\s\S]{0,300}?(?:wrote|schrieb|a écrit|escribió|ha scritto|schreef|escreveu|napisał|skrev)\s*:\s*$/i;
const ORIGINAL = /^\s*-{2,}\s*(?:original message|ursprüngliche nachricht|message d'origine|mensaje original)\s*-{2,}/i;
const HEADER_FROM = /^\s*\*?(?:from|von|de|da|van)\s*:\*?\s+\S/i;
const HEADER_NEXT = /^\s*\*?(?:sent|date|envoyé|gesendet|enviado|inviato|verzonden|to|an|à|para)\s*:\*?/i;

export type Trimmed = { text: string; trimmed: boolean };

/** Plain text: cut at the first quote marker. */
export function trimQuotedText(text: string | null | undefined): Trimmed {
  const src = text ?? "";
  const lines = src.split(/\r?\n/);
  let cut = -1;
  for (let i = 0; i < lines.length && cut < 0; i++) {
    const l = lines[i];
    // the "wrote:" line is often wrapped onto two or three lines
    if (/^\s*(?:on|am|le|el|il|op|em|w dniu|den)\b/i.test(l) && [0, 1, 2].some((k) => WROTE.test(lines.slice(i, i + k + 1).join(" ")))) cut = i;
    else if (ORIGINAL.test(l)) cut = i;
    else if (/^\s*_{20,}\s*$/.test(l) && lines.slice(i + 1, i + 4).some((x) => HEADER_FROM.test(x))) cut = i;
    else if (HEADER_FROM.test(l) && lines.slice(i + 1, i + 5).some((x) => HEADER_NEXT.test(x)) && i > 0) cut = i;
    // a run of "> " lines that lasts to the end
    else if (/^\s*>/.test(l) && lines.slice(i).every((x) => !x.trim() || /^\s*>/.test(x))) cut = i;
  }
  if (cut < 0) return { text: src, trimmed: false };
  const kept = lines.slice(0, cut).join("\n").replace(/\s+$/, "");
  return kept.trim() ? { text: kept, trimmed: true } : { text: src, trimmed: false };
}

// Containers that hold only the quoted mail
const QUOTE_BLOCKS = [
  ".gmail_quote", ".gmail_extra", "blockquote[type=cite]", ".yahoo_quoted", "[id^=yahoo_quoted]", ".protonmail_quote",
  "#mail-editor-reference-message-container", ".zmail_extra", "[data-marker=__QUOTED_TEXT__]", ".moz-cite-prefix", ".OutlookMessageHeader",
].join(",");
// Markers after which everything is history (Outlook puts the old mail as siblings, not in a container)
const CUT_FROM = ["#appendonsend", "#divRplyFwdMsg", "hr#stopSpelling", "div[style*='border-top:solid #E1E1E1']", "div[style*='border-top: solid #E1E1E1']", "div[style*='border-top:solid #B5C4DF']"].join(",");

/** HTML (browser only): remove quoted history. Returns the original when there is nothing to cut. */
export function trimQuotedHtml(html: string): { html: string; trimmed: boolean } {
  if (typeof DOMParser === "undefined" || !html) return { html, trimmed: false };
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;
  let changed = false;
  const marker = body.querySelector(CUT_FROM);
  if (marker) {
    let n: Node | null = marker;
    while (n && n !== body) { const up: Node | null = n.parentNode; while (n.nextSibling) n.nextSibling.parentNode!.removeChild(n.nextSibling); if (n === marker) up?.removeChild(n); n = up; }
    changed = true;
  }
  // A forward is the content itself, so it stays
  const fwd = (el: Element) => /forwarded message|begin forwarded/i.test(`${el.previousElementSibling?.textContent ?? ""} ${(el.textContent ?? "").slice(0, 300)}`);
  body.querySelectorAll(QUOTE_BLOCKS).forEach((el) => { if (!fwd(el)) { el.remove(); changed = true; } });
  // Any other blockquote introduced by an "... wrote:" line (ours, and many smaller clients)
  body.querySelectorAll("blockquote").forEach((bq) => {
    let prev = bq.previousSibling;
    while (prev && prev.nodeType === 3 && !prev.textContent?.trim()) prev = prev.previousSibling;
    if (prev && WROTE.test((prev.textContent ?? "").replace(/\s+/g, " "))) { prev.parentNode?.removeChild(prev); bq.remove(); changed = true; }
  });
  if (!changed) return { html, trimmed: false };
  // Drop empty lines left at the end
  let last = body.lastChild;
  while (last && ((last.nodeType === 3 && !last.textContent?.trim()) || (last.nodeName === "BR") || (last.nodeType === 1 && !last.textContent?.trim() && !(last as Element).querySelector("img,table,video")))) { body.removeChild(last); last = body.lastChild; }
  if (!body.textContent?.trim() && !body.querySelector("img,table")) return { html, trimmed: false };
  const styles = Array.from(doc.head.querySelectorAll("style")).map((s) => s.outerHTML).join("");
  return { html: styles + body.innerHTML, trimmed: true };
}

const BLOCK = /^(P|DIV|LI|TR|H[1-6]|BLOCKQUOTE|PRE|UL|OL)$/;
function textOf(doc: Document): string {
  let out = "";
  const walk = (n: Node) => {
    if (n.nodeType === 3) { out += (n.textContent ?? "").replace(/\s+/g, " "); return; }
    if (n.nodeName === "BR") { out += "\n"; return; }
    const block = BLOCK.test(n.nodeName);
    if (block && out && !out.endsWith("\n")) out += "\n";
    n.childNodes.forEach(walk);
    if (block && !out.endsWith("\n")) out += "\n";
  };
  walk(doc.body);
  const text = out.split("\n").map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text;
}

/** HTML that is only words and line breaks (no images, tables, links or styling), as plain text; null otherwise. Browser only. */
export function simpleHtmlText(html: string): string | null {
  if (typeof DOMParser === "undefined" || !html) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (doc.querySelector("img,table,a[href],video,audio,svg,style,form,iframe,hr,h1,h2,h3,[bgcolor],[style*=background]")) return null;
  const text = textOf(doc);
  return text.length <= 5000 ? text : null;
}

/** Readable text of any HTML (browser only): for the AI and for switching a formatted draft back to plain. */
export function htmlPlainText(html: string): string {
  if (typeof DOMParser === "undefined" || !html) return "";
  return textOf(new DOMParser().parseFromString(html, "text/html"));
}
