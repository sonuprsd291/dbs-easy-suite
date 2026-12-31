/** Reading delivery failure notices, and deciding when an address is dead. Pure: no database, no network. */

/** The server says this address doesn't exist or is closed. A full mailbox, a spam block or a policy refusal is not that. */
export function deadAddress(status: string | null, text: string): boolean {
  if (status && /^5\.(1\.(1|2|3|6|10)|2\.1)$/.test(status)) return true;
  if (status && !/^5\.(0|1)\.0$/.test(status)) return false;
  return /(user|mailbox|recipient|address|account)[^.\n]{0,40}(unknown|not found|does ?n.t exist|does not exist|disabled|no longer (available|exists))|no such (user|recipient|mailbox)|unknown user|invalid recipient/i.test(text);
}
/** "5.1.1" out of an SMTP reply such as "550-5.1.1 The email account…" */
export const statusIn = (text: string) => /(?:^|[^\d.])([245]\.\d{1,3}\.\d{1,3})(?![\d.])/.exec(text)?.[1] ?? null;

export type Bounce = { recipient: string | null; status: string | null; reason: string; dead: boolean; messageIds: string[] };

/** A "mail delivery failed" notice (RFC 3464). Null for anything else, including "still trying" notices. */
export function parseBounce(raw: string): Bounce | null {
  const head = raw.slice(0, raw.search(/\r?\n\r?\n/) + 1 || undefined).replace(/\r?\n[ \t]+/g, " ");
  if (!/^content-type:\s*multipart\/report\b[^\n]*report-type="?delivery-status/im.test(head)) return null;
  const flat = raw.replace(/\r?\n[ \t]+/g, " ");
  if (!/^action:\s*failed\b/im.test(flat)) return null;
  const line = (k: string) => new RegExp(`^${k}:\\s*(.+)$`, "im").exec(flat)?.[1].trim() ?? null;
  const strip = (v: string | null) => v?.replace(/^rfc822;\s*/i, "").replace(/[<>]/g, "").trim().toLowerCase() || null;
  const recipient = strip(line("final-recipient")) ?? strip(line("original-recipient"));
  const diag = line("diagnostic-code")?.replace(/^smtp;\s*/i, "") ?? "";
  // The diagnostic is more exact than the Status line, which some servers always set to 5.0.0
  const st = line("status")?.match(/\d\.\d+\.\d+/)?.[0] ?? null;
  const status = st && !/\.0\.0$/.test(st) ? st : statusIn(diag) ?? st;
  const own = /^message-id:\s*(<[^>\s]+>)/im.exec(head)?.[1];
  const messageIds = [...new Set([...flat.matchAll(/^(?:message-id|in-reply-to|references|x-original-message-id):\s*(.+)$/gim)].flatMap((m) => m[1].match(/<[^>\s]+>/g) ?? []))].filter((id) => id !== own);
  return { recipient, status, reason: (diag || `Delivery failed${status ? ` (${status})` : ""}`).replace(/\s+/g, " ").slice(0, 300), dead: deadAddress(status, diag), messageIds };
}

/** Out-of-office and other automatic answers: not a person writing back */
export function isAutoReply(headers: { get(k: string): unknown }): boolean {
  const h = (k: string) => String(headers.get(k) ?? "").toLowerCase();
  return (!!h("auto-submitted") && h("auto-submitted") !== "no") || !!h("x-autoreply") || !!h("x-autorespond") || /auto_reply/.test(h("precedence"));
}
