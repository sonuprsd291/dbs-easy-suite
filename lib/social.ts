/**
 * Instagram and Facebook in the CRM inbox: DMs (Instagram Direct, Messenger) land in the same inbox as
 * WhatsApp chats, and comments on your posts land in a Comments list where you can reply publicly,
 * reply privately by DM, hide them, or turn the person into a lead.
 *
 * Uses the Facebook Page connected in Core settings → Instagram & Facebook (and the Instagram professional
 * account linked to that Page). Meta sends events to the same webhook as Instant Forms.
 * Switched on by the "socialInbox" feature.
 */
import { autoAssign } from "./assign";
import { getSetting, META_GRAPH_VERSION } from "./config";
import { createId } from "@paralleldrive/cuid2";
import db, { getDb, type Conversation } from "./db";
import { featureOn } from "./features";
import { applyFieldRules } from "./field-rules";
import { leadAudience, notify } from "./notifications";

const GRAPH = `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/${META_GRAPH_VERSION}`;

export type Channel = "whatsapp" | "instagram" | "messenger";
export type Platform = "instagram" | "facebook";
export const CHANNEL_LABEL: Record<Channel, string> = { whatsapp: "WhatsApp", instagram: "Instagram", messenger: "Messenger" };

// ── Storage ─────────────────────────────────────────────────────────────────

let ready = false;
function sd() {
  const g = getDb();
  if (ready) return g;
  const cols = (g.prepare("PRAGMA table_info(Conversation)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("channel")) g.exec("ALTER TABLE Conversation ADD COLUMN channel TEXT NOT NULL DEFAULT 'whatsapp'");
  if (!cols.includes("handle")) g.exec("ALTER TABLE Conversation ADD COLUMN handle TEXT");
  g.exec(`
    CREATE TABLE IF NOT EXISTS SocialComment (
      id TEXT PRIMARY KEY, platform TEXT NOT NULL, commentId TEXT NOT NULL UNIQUE, parentId TEXT,
      postId TEXT, postUrl TEXT, postText TEXT,
      fromId TEXT, fromName TEXT, fromHandle TEXT, text TEXT, direction TEXT NOT NULL DEFAULT 'inbound',
      status TEXT NOT NULL DEFAULT 'open', hidden INTEGER NOT NULL DEFAULT 0, repliedAt TEXT, repliedBy TEXT,
      leadId TEXT, sentBy TEXT, createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_social_comment_status ON SocialComment(status, createdAt);
    CREATE INDEX IF NOT EXISTS idx_social_comment_post ON SocialComment(postId);
  `);
  ready = true;
  return g;
}
/** Make sure the columns exist before the inbox reads them */
export function ensureSocialTables() { sd(); }

export type SocialComment = {
  id: string; platform: Platform; commentId: string; parentId: string | null; postId: string | null; postUrl: string | null; postText: string | null;
  fromId: string | null; fromName: string | null; fromHandle: string | null; text: string | null; direction: "inbound" | "outbound";
  status: "open" | "done"; hidden: number; repliedAt: string | null; repliedBy: string | null; leadId: string | null; sentBy: string | null; createdAt: string;
};

// ── Settings and the Graph API ─────────────────────────────────────────────

export const socialOn = () => featureOn("socialInbox");

export function socialConfig() {
  return {
    pageId: getSetting("meta.pageId", "META_PAGE_ID"),
    token: getSetting("social.pageToken", "META_PAGE_TOKEN") || getSetting("meta.leadsToken", "META_LEADS_TOKEN") || getSetting("meta.accessToken", "META_ACCESS_TOKEN"),
    igId: getSetting("social.igId", "META_IG_ID"),
    igUsername: getSetting("social.igUsername", ""),
    pageName: getSetting("social.pageName", ""),
  };
}

export class GraphError extends Error { constructor(msg: string, public code?: number) { super(msg); } }

async function graph<T>(path: string, token: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const url = `${GRAPH}/${path}`;
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GraphError(data?.error?.error_user_msg || data?.error?.message || `Meta API error ${res.status}`, data?.error?.code);
  return data as T;
}

// The Page token (from a user or system-user token), kept for an hour
let pageTokenCache: { key: string; token: string; at: number } | null = null;
async function pageToken(): Promise<string> {
  const { pageId, token } = socialConfig();
  if (!pageId || !token) throw new GraphError("Connect your Facebook Page first (Core settings → Instagram & Facebook).");
  const key = `${pageId}:${token.slice(-12)}`;
  if (pageTokenCache?.key === key && Date.now() - pageTokenCache.at < 3600_000) return pageTokenCache.token;
  let t = token;
  try { const r = await graph<{ access_token?: string }>(`${encodeURIComponent(pageId)}?fields=access_token`, token); if (r.access_token) t = r.access_token; } catch { /* already a Page token */ }
  pageTokenCache = { key, token: t, at: Date.now() };
  return t;
}

/** The Meta app the token belongs to */
async function ourAppId(tok: string): Promise<string | null> {
  try { return (await graph<{ id?: string }>("app", tok)).id ?? null; } catch { return null; }
}
/** The fields our app is subscribed to on the Page (null when our app isn't subscribed) */
async function ourSubscription(pageId: string, tok: string, appId: string): Promise<string[] | null> {
  const s = await graph<{ data?: { id?: string; subscribed_fields?: string[] }[] }>(`${encodeURIComponent(pageId)}/subscribed_apps`, tok);
  const mine = s.data?.find((a) => String(a.id) === appId);
  return mine ? mine.subscribed_fields ?? [] : null;
}

/** Check the connection, find the linked Instagram account, and subscribe the Page to messages and comments */
export async function connect(): Promise<{ pageName: string; igUsername: string | null; subscribed: string[]; warning: string | null }> {
  const { pageId } = socialConfig();
  pageTokenCache = null;
  const tok = await pageToken();
  const page = await graph<{ name?: string; instagram_business_account?: { id: string; username?: string } }>(
    `${encodeURIComponent(pageId)}?fields=name,instagram_business_account{id,username}`, tok);
  db.settings.set("social.pageName", page.name ?? "");
  db.settings.set("social.igId", page.instagram_business_account?.id ?? "");
  db.settings.set("social.igUsername", page.instagram_business_account?.username ?? "");
  // Subscribe to as much as the token allows, always keeping what the Page is already subscribed to
  // (e.g. leadgen for Instant Forms): Meta replaces the whole list on each call
  // The list holds every app subscribed to the Page (Zapier, other tools…): only ours counts
  const appId = await ourAppId(tok);
  let current: string[] = ["leadgen"]; // can't tell which entry is ours: keep Instant Forms subscribed to be safe
  if (appId) {
    try { current = (await ourSubscription(pageId, tok, appId)) ?? []; } catch { /* keep the safe default */ }
  }
  const DM = ["messages", "message_echoes", "messaging_postbacks"];
  const keep = (set: string[]) => [...new Set([...current, ...set])];
  const tries = [keep([...DM, "feed"]), keep(["feed"])];
  let warning: string | null = null, lastErr = "";
  let done = false;
  for (const set of tries) {
    try { await graph(`${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=${set.join(",")}`, tok, { method: "POST" }); done = true;
      if (!set.includes("messages")) warning = "Connected for comments only. Messenger and Instagram DMs need the pages_messaging permission on your token (and instagram_manage_messages for Instagram). Add them to the token, then Reconnect.";
      break;
    } catch (e) { lastErr = e instanceof Error ? e.message : String(e); }
  }
  if (!done) throw new GraphError(`Couldn't subscribe the Page to messages or comments (nothing was changed): ${lastErr}. The token needs pages_manage_metadata, plus pages_messaging for DMs.`);
  if (!page.instagram_business_account) warning = [warning, "No Instagram professional account is linked to this Page yet. Link it in Meta Business Suite (Settings → Linked accounts), then Reconnect."].filter(Boolean).join(" ");
  let subscribed: string[] = [];
  if (appId) {
    try { subscribed = (await ourSubscription(pageId, tok, appId)) ?? []; } catch { /* not readable with this token */ }
  }
  return { pageName: page.name ?? "", igUsername: page.instagram_business_account?.username ?? null, subscribed, warning };
}

// ── Conversations (DMs) ───────────────────────────────────────────────────

const keyFor = (ch: Exclude<Channel, "whatsapp">, userId: string) => `${ch === "instagram" ? "ig" : "fb"}:${userId}`;
export const channelOf = (c: { channel?: string | null }): Channel => (c.channel === "instagram" || c.channel === "messenger" ? c.channel : "whatsapp");
export const socialUserId = (c: { waId: string }) => c.waId.replace(/^(ig|fb):/, "");

function upsertConversation(ch: Exclude<Channel, "whatsapp">, userId: string, name?: string | null, handle?: string | null): Conversation {
  const g = sd();
  const waId = keyFor(ch, userId);
  const conv = db.conversation.upsertByWaId({ waId, phone: "", name: name || null });
  if ((conv as { channel?: string }).channel !== ch || (handle && (conv as { handle?: string }).handle !== handle)) {
    g.prepare("UPDATE Conversation SET channel = ?, handle = COALESCE(?, handle) WHERE id = ?").run(ch, handle ?? null, conv.id);
  }
  return db.conversation.findById(conv.id) as unknown as Conversation;
}

/** Their name and @username, best effort */
async function profile(ch: Exclude<Channel, "whatsapp">, userId: string): Promise<{ name: string | null; handle: string | null }> {
  try {
    const tok = await pageToken();
    if (ch === "instagram") {
      const p = await graph<{ name?: string; username?: string }>(`${encodeURIComponent(userId)}?fields=name,username`, tok);
      return { name: p.name || (p.username ? `@${p.username}` : null), handle: p.username ?? null };
    }
    const p = await graph<{ first_name?: string; last_name?: string; name?: string }>(`${encodeURIComponent(userId)}?fields=first_name,last_name,name`, tok);
    return { name: p.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || null, handle: null };
  } catch { return { name: null, handle: null }; }
}

/** A new person writing becomes a lead (or is matched to the lead already linked to the chat) */
function ensureLead(conv: Conversation, ch: Exclude<Channel, "whatsapp">, name: string | null, handle: string | null) {
  if (conv.leadId) { const l = db.lead.findById(conv.leadId); if (l) return { lead: l, created: false }; }
  const stage = db.stage.first();
  if (!stage) return null;
  const lead = autoAssign(applyFieldRules(db.lead.create({
    name: name || (handle ? `@${handle}` : ch === "instagram" ? "Instagram user" : "Facebook user"),
    source: ch === "instagram" ? "instagram" : "facebook", stageId: stage.id,
    utmSource: ch === "instagram" ? "instagram" : "facebook", utmMedium: "dm",
    ...(handle ? { notes: `Instagram: @${handle}` } : {}),
  })));
  db.conversation.linkLead(conv.id, lead.id);
  db.leadNote.add(lead.id, null, `${CHANNEL_LABEL[ch]} chat started`, "system");
  return { lead: db.lead.findById(lead.id)!, created: true };
}

type MsgEvent = {
  sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; attachments?: { type?: string; payload?: { url?: string } }[]; reply_to?: { mid?: string } };
  postback?: { title?: string; payload?: string; mid?: string };
  read?: unknown; reaction?: { mid?: string; emoji?: string; action?: string };
};

async function onMessage(ch: Exclude<Channel, "whatsapp">, ownIds: string[], e: MsgEvent) {
  const m = e.message ?? (e.postback ? { mid: e.postback.mid, text: e.postback.title } : null);
  if (e.reaction?.mid) {
    const target = db.message.findByWaId(e.reaction.mid);
    if (target) db.message.setReaction(target.id, e.reaction.action === "unreact" ? null : e.reaction.emoji || null, true);
    return;
  }
  if (!m?.mid || m.is_deleted || db.message.existsByWaId(m.mid)) return;
  const echo = !!m.is_echo || ownIds.includes(String(e.sender?.id));
  const userId = String(echo ? e.recipient?.id : e.sender?.id);
  if (!userId || userId === "undefined" || ownIds.includes(userId)) return;
  const known = db.conversation.findByWaId(keyFor(ch, userId));
  const who = known?.name ? { name: known.name, handle: (known as { handle?: string }).handle ?? null } : await profile(ch, userId);
  const conv = upsertConversation(ch, userId, who.name, who.handle);
  const att = m.attachments?.[0];
  const kind = att?.type === "image" ? "image" : att?.type === "video" ? "video" : att?.type === "audio" ? "audio" : att ? "document" : "text";
  const label = ({ image: "📷 Photo", video: "🎥 Video", audio: "🎤 Voice message", document: att?.type === "story_mention" ? "Mentioned you in their story" : att?.type === "share" ? "Shared a post" : "📎 Attachment" } as Record<string, string>)[kind];
  const text = (m.text ?? "").trim() || label || "";
  db.message.create({
    conversationId: conv.id, waMessageId: m.mid, direction: echo ? "outbound" : "inbound", type: "text",
    body: att?.payload?.url && kind !== "text" ? `${text}\n${att.payload.url}` : text, status: echo ? "sent" : "delivered",
    replyToWaId: m.reply_to?.mid ?? null, createdAt: e.timestamp ? new Date(e.timestamp).toISOString() : undefined, quiet: echo,
  });
  if (echo) return;
  const r = ensureLead(conv, ch, who.name, who.handle);
  const name = r?.lead.name ?? who.name ?? CHANNEL_LABEL[ch];
  if (r?.created) notify(leadAudience(r.lead), { kind: "lead", title: `New ${CHANNEL_LABEL[ch]} lead`, body: `${name}: ${text}`.slice(0, 140), url: `/crm/leads/${r.lead.id}` });
  else notify(r ? leadAudience(r.lead) : leadAudience({}), { kind: "message", title: `${name} · ${CHANNEL_LABEL[ch]}`, body: text.slice(0, 140), url: "/crm/social", group: `chat:${conv.id}` });
}

/** Reply in a DM (24 hours after their last message; Meta's rule) */
export async function sendDm(conv: { id: string; waId: string; channel?: string | null }, text: string): Promise<{ mid: string }> {
  const ch = channelOf(conv);
  if (ch === "whatsapp") throw new GraphError("Not an Instagram or Messenger chat");
  const { pageId } = socialConfig();
  const tok = await pageToken();
  const r = await graph<{ message_id?: string }>(`${encodeURIComponent(pageId)}/messages`, tok, {
    method: "POST", body: { recipient: { id: socialUserId(conv) }, messaging_type: "RESPONSE", message: { text } },
  });
  return { mid: r.message_id ?? `local-${createId()}` };
}

// ── Comments ──────────────────────────────────────────────────────────────

function saveComment(c: Omit<SocialComment, "id" | "status" | "hidden" | "repliedAt" | "repliedBy" | "leadId"> & { status?: string }) {
  const g = sd();
  if (g.prepare("SELECT 1 FROM SocialComment WHERE commentId = ?").get(c.commentId)) return null;
  const id = createId();
  g.prepare(`INSERT INTO SocialComment (id, platform, commentId, parentId, postId, postUrl, postText, fromId, fromName, fromHandle, text, direction, status, sentBy, createdAt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, c.platform, c.commentId, c.parentId, c.postId, c.postUrl, c.postText, c.fromId, c.fromName, c.fromHandle, c.text, c.direction, c.status ?? (c.direction === "outbound" ? "done" : "open"), c.sentBy, c.createdAt);
  return id;
}

// Post captions and links, fetched once per post
const postInfo = new Map<string, { url: string | null; text: string | null }>();
async function post(platform: Platform, postId: string): Promise<{ url: string | null; text: string | null }> {
  if (postInfo.has(postId)) return postInfo.get(postId)!;
  let out = { url: null as string | null, text: null as string | null };
  try {
    const tok = await pageToken();
    if (platform === "instagram") { const p = await graph<{ permalink?: string; caption?: string }>(`${encodeURIComponent(postId)}?fields=permalink,caption`, tok); out = { url: p.permalink ?? null, text: p.caption ?? null }; }
    else { const p = await graph<{ permalink_url?: string; message?: string }>(`${encodeURIComponent(postId)}?fields=permalink_url,message`, tok); out = { url: p.permalink_url ?? null, text: p.message ?? null }; }
  } catch { /* shown without the post */ }
  if (postInfo.size > 500) postInfo.clear();
  postInfo.set(postId, out);
  return out;
}

async function onComment(platform: Platform, ownIds: string[], v: Record<string, unknown>) {
  const commentId = String(v.comment_id ?? v.id ?? "");
  if (!commentId) return;
  if (platform === "facebook" && (v.item !== "comment" || (v.verb && v.verb !== "add"))) {
    if (v.item === "comment" && v.verb === "remove") sd().prepare("UPDATE SocialComment SET status = 'done', hidden = 1 WHERE commentId = ?").run(commentId);
    return;
  }
  const from = (v.from ?? {}) as { id?: string; name?: string; username?: string };
  const mine = !!from.id && ownIds.includes(String(from.id));
  const postId = String(platform === "instagram" ? (v.media as { id?: string } | undefined)?.id ?? "" : v.post_id ?? "") || null;
  const p = postId ? await post(platform, postId) : { url: null, text: null };
  const id = saveComment({
    platform, commentId, parentId: (v.parent_id as string) && v.parent_id !== v.post_id ? String(v.parent_id) : null, postId, postUrl: p.url, postText: p.text ? p.text.slice(0, 500) : null,
    fromId: from.id ? String(from.id) : null, fromName: from.name ?? (from.username ? `@${from.username}` : null), fromHandle: from.username ?? null,
    text: String(v.message ?? v.text ?? "").slice(0, 4000), direction: mine ? "outbound" : "inbound", sentBy: null,
    createdAt: typeof v.created_time === "number" ? new Date(v.created_time * 1000).toISOString() : new Date().toISOString(),
  });
  if (id && !mine) notify(leadAudience({}), { kind: "message", title: `New ${platform === "instagram" ? "Instagram" : "Facebook"} comment`, body: `${from.name ?? (from.username ? `@${from.username}` : "Someone")}: ${String(v.message ?? v.text ?? "")}`.slice(0, 140), url: "/crm/social?tab=comments", group: "social-comments" });
}

export function listComments(f: { status?: "open" | "done" | "all"; platform?: Platform } = {}) {
  const where: string[] = ["1 = 1"], args: string[] = [];
  if (f.status && f.status !== "all") { where.push("(status = ? OR direction = 'outbound')"); args.push(f.status); }
  if (f.platform) { where.push("platform = ?"); args.push(f.platform); }
  return sd().prepare(`SELECT c.*, u.name AS sentByName FROM SocialComment c LEFT JOIN User u ON u.id = COALESCE(c.sentBy, c.repliedBy) WHERE ${where.join(" AND ")} ORDER BY createdAt DESC LIMIT 500`).all(...args) as (SocialComment & { sentByName: string | null })[];
}
export const commentCounts = () => sd().prepare("SELECT COUNT(*) AS n FROM SocialComment WHERE status = 'open' AND direction = 'inbound'").get() as { n: number };
export const getComment = (id: string) => (sd().prepare("SELECT * FROM SocialComment WHERE id = ?").get(id) as SocialComment | undefined) ?? null;

/** Reply under the comment, for everyone to see */
export async function replyPublic(c: SocialComment, text: string, userId: string) {
  const tok = await pageToken();
  const r = c.platform === "instagram"
    ? await graph<{ id: string }>(`${encodeURIComponent(c.commentId)}/replies`, tok, { method: "POST", body: { message: text } })
    : await graph<{ id: string }>(`${encodeURIComponent(c.commentId)}/comments`, tok, { method: "POST", body: { message: text } });
  const { pageName, igUsername } = socialConfig();
  saveComment({ platform: c.platform, commentId: r.id, parentId: c.commentId, postId: c.postId, postUrl: c.postUrl, postText: c.postText,
    fromId: null, fromName: c.platform === "instagram" ? (igUsername ? `@${igUsername}` : "You") : pageName || "You", fromHandle: igUsername || null,
    text, direction: "outbound", sentBy: userId, createdAt: new Date().toISOString() });
  sd().prepare("UPDATE SocialComment SET status = 'done', repliedAt = ?, repliedBy = ? WHERE id = ?").run(new Date().toISOString(), userId, c.id);
}

/** Answer a comment in their DMs (once per comment, within 7 days); the chat then continues in the inbox */
export async function replyPrivate(c: SocialComment, text: string, userId: string) {
  const { pageId } = socialConfig();
  const tok = await pageToken();
  const r = await graph<{ recipient_id?: string; message_id?: string }>(`${encodeURIComponent(pageId)}/messages`, tok, {
    method: "POST", body: { recipient: { comment_id: c.commentId }, message: { text } },
  });
  const ch = c.platform === "instagram" ? "instagram" : "messenger";
  const userIdThere = r.recipient_id || c.fromId;
  let conversationId: string | null = null;
  if (userIdThere) {
    const conv = upsertConversation(ch, userIdThere, c.fromName, c.fromHandle);
    conversationId = conv.id;
    if (c.leadId && !conv.leadId) db.conversation.linkLead(conv.id, c.leadId);
    db.message.create({ conversationId: conv.id, waMessageId: r.message_id ?? `local-${createId()}`, direction: "outbound", type: "text", body: text, status: "sent", sentBy: userId });
  }
  sd().prepare("UPDATE SocialComment SET status = 'done', repliedAt = ?, repliedBy = ? WHERE id = ?").run(new Date().toISOString(), userId, c.id);
  return { conversationId };
}

export async function setHidden(c: SocialComment, hidden: boolean) {
  const tok = await pageToken();
  if (c.platform === "instagram") await graph(`${encodeURIComponent(c.commentId)}?hide=${hidden}`, tok, { method: "POST" });
  else await graph(`${encodeURIComponent(c.commentId)}?is_hidden=${hidden}`, tok, { method: "POST" });
  sd().prepare("UPDATE SocialComment SET hidden = ? WHERE id = ?").run(hidden ? 1 : 0, c.id);
}

export function setCommentStatus(id: string, status: "open" | "done") { sd().prepare("UPDATE SocialComment SET status = ? WHERE id = ?").run(status, id); }

/** The commenter as a lead (or the lead already made from them) */
export function leadFromComment(c: SocialComment, userId: string) {
  if (c.leadId && db.lead.findById(c.leadId)) return db.lead.findById(c.leadId)!;
  const same = c.fromId ? sd().prepare("SELECT leadId FROM SocialComment WHERE fromId = ? AND leadId IS NOT NULL LIMIT 1").get(c.fromId) as { leadId: string } | undefined : undefined;
  let lead = same?.leadId ? db.lead.findById(same.leadId) : null;
  if (!lead) {
    const stage = db.stage.first();
    lead = autoAssign(applyFieldRules(db.lead.create({
      name: c.fromName || (c.fromHandle ? `@${c.fromHandle}` : "Social user"), source: c.platform, stageId: stage?.id,
      utmSource: c.platform, utmMedium: "comment", notes: `Commented: "${(c.text ?? "").slice(0, 300)}"${c.postUrl ? `\nOn: ${c.postUrl}` : ""}`,
    })));
    db.leadNote.add(lead.id, userId, `Lead made from a ${c.platform === "instagram" ? "Instagram" : "Facebook"} comment`, "system");
  }
  if (c.fromId) sd().prepare("UPDATE SocialComment SET leadId = ? WHERE fromId = ?").run(lead.id, c.fromId);
  else sd().prepare("UPDATE SocialComment SET leadId = ? WHERE id = ?").run(lead.id, c.id);
  return lead;
}

// ── Webhook ───────────────────────────────────────────────────────────────

type Entry = { id?: string; messaging?: MsgEvent[]; changes?: { field?: string; value?: Record<string, unknown> }[] };

/** Meta webhook events for Pages ("page") and Instagram ("instagram"). Returns false when it isn't ours. */
export async function handleSocialWebhook(body: { object?: string; entry?: Entry[] }): Promise<void> {
  if (!socialOn()) return;
  const { pageId, igId } = socialConfig();
  const own = [pageId, igId].filter(Boolean);
  const ig = body.object === "instagram";
  for (const entry of body.entry ?? []) {
    const ownIds = [...own, String(entry.id ?? "")];
    for (const e of entry.messaging ?? []) {
      try { await onMessage(ig ? "instagram" : "messenger", ownIds, e); } catch (err) { console.warn("[social] message", err instanceof Error ? err.message : err); }
    }
    for (const ch of entry.changes ?? []) {
      try {
        if (ig && ch.field === "comments" && ch.value) await onComment("instagram", ownIds, ch.value);
        else if (!ig && ch.field === "feed" && ch.value) await onComment("facebook", ownIds, ch.value);
        // Instagram DMs can also arrive as a "messages" change
        else if (ig && ch.field === "messages" && ch.value) await onMessage("instagram", ownIds, ch.value as MsgEvent);
      } catch (err) { console.warn("[social] change", err instanceof Error ? err.message : err); }
    }
  }
}
