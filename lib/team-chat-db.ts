import { getDb } from "@/lib/db";
import type { ChatEmoji, ChatReaction, ChatRecord, ChatRecordKind } from "@/lib/team-chat-types";

type StoredMessage = {
  id: number;
  senderId: string | null;
  senderName: string;
  body: string;
  createdAt: string;
  recordKind: ChatRecordKind | null;
  recordId: string | null;
  replyId: number | null;
  replyAuthor: string | null;
  replyBody: string | null;
};

const PAGE_SIZE = 50;
let ready = false;
function database() {
  const db = getDb();
  if (!ready) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS TeamChatMessage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL,
        senderId TEXT NOT NULL,
        clientId TEXT NOT NULL,
        body TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        recordKind TEXT,
        recordId TEXT,
        UNIQUE (senderId, clientId)
      );
      CREATE INDEX IF NOT EXISTS TeamChatMessage_channel_id ON TeamChatMessage (channel, id);
      CREATE TABLE IF NOT EXISTS TeamChatReply (
        messageId INTEGER PRIMARY KEY REFERENCES TeamChatMessage(id) ON DELETE CASCADE,
        replyTo INTEGER NOT NULL REFERENCES TeamChatMessage(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS TeamChatReaction (
        messageId INTEGER NOT NULL REFERENCES TeamChatMessage(id) ON DELETE CASCADE,
        userId TEXT NOT NULL,
        emoji TEXT NOT NULL,
        PRIMARY KEY (messageId, userId, emoji)
      );
      CREATE TABLE IF NOT EXISTS TeamChatRead (
        userId TEXT NOT NULL,
        channel TEXT NOT NULL,
        lastSeen INTEGER NOT NULL,
        PRIMARY KEY (userId, channel)
      );
    `);
    ready = true;
  }
  return db;
}

export function chatChannel(userId: string, peerId: string) {
  return peerId ? JSON.stringify([userId, peerId].sort()) : "team";
}

export function chatPage(channel: string, before?: number, search = "") {
  const rows = database().prepare(`
    SELECT m.id, u.id AS senderId, coalesce(u.name, 'Former teammate') AS senderName,
      m.body, m.createdAt, m.recordKind, m.recordId, parent.id AS replyId,
      coalesce(author.name, 'Former teammate') AS replyAuthor, substr(parent.body, 1, 240) AS replyBody
    FROM TeamChatMessage m LEFT JOIN User u ON u.id = m.senderId
    LEFT JOIN TeamChatReply r ON r.messageId = m.id
    LEFT JOIN TeamChatMessage parent ON parent.id = r.replyTo AND parent.channel = m.channel
    LEFT JOIN User author ON author.id = parent.senderId
    WHERE m.channel = ?
      ${before ? "AND m.id < ?" : ""}
      ${search ? "AND instr(lower(m.body), lower(?)) > 0" : ""}
    ORDER BY m.id DESC LIMIT ?
  `).all(channel, ...(before ? [before] : []), ...(search ? [search] : []), PAGE_SIZE + 1) as StoredMessage[];
  const more = rows.length > PAGE_SIZE;
  const messages = rows.slice(0, PAGE_SIZE);
  return { messages: messages.reverse(), more };
}

export function chatUnread(userId: string, channels: string[]) {
  const unread = database().prepare(`
    SELECT count(*) AS count FROM TeamChatMessage
    WHERE channel = ? AND senderId != ? AND id > coalesce(
      (SELECT lastSeen FROM TeamChatRead WHERE userId = ? AND channel = TeamChatMessage.channel), 0
    )
  `);
  return channels.map(channel => (unread.get(channel, userId, userId) as { count: number }).count);
}

export function chatReactions(userId: string, messageIds: number[]) {
  const grouped = new Map<number, ChatReaction[]>();
  if (!messageIds.length) return grouped;
  const rows = database().prepare(`
    SELECT messageId, emoji, count(*) AS count, max(userId = ?) AS mine FROM TeamChatReaction
    WHERE messageId IN (${messageIds.map(() => "?").join(",")}) GROUP BY messageId, emoji
  `).all(userId, ...messageIds) as (ChatReaction & { messageId: number })[];
  for (const { messageId, ...reaction } of rows) {
    const reactions = grouped.get(messageId) ?? [];
    reactions.push(reaction);
    grouped.set(messageId, reactions);
  }
  return grouped;
}

export function setChatReaction(channel: string, userId: string, id: number, emoji: ChatEmoji, selected: boolean) {
  const db = database();
  if (!db.prepare("SELECT 1 FROM TeamChatMessage WHERE channel = ? AND id = ?").get(channel, id)) return null;
  if (selected) db.prepare("INSERT OR IGNORE INTO TeamChatReaction (messageId, userId, emoji) VALUES (?, ?, ?)").run(id, userId, emoji);
  else db.prepare("DELETE FROM TeamChatReaction WHERE messageId = ? AND userId = ? AND emoji = ?").run(id, userId, emoji);
  return chatReactions(userId, [id]).get(id) ?? [];
}

export function saveChatMessage(channel: string, senderId: string, clientId: string, body: string, record: ChatRecord | null, replyTo: number | null = null) {
  const db = database();
  return db.transaction(() => {
    if (replyTo != null && !db.prepare("SELECT 1 FROM TeamChatMessage WHERE channel = ? AND id = ?").get(channel, replyTo)) {
      return { missingReply: true } as const;
    }
    const result = db.prepare(`
      INSERT INTO TeamChatMessage (channel, senderId, clientId, body, createdAt, recordKind, recordId)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(senderId, clientId) DO NOTHING
    `).run(channel, senderId, clientId, body, new Date().toISOString(), record?.kind ?? null, record?.id ?? null);
    if (result.changes) {
      const id = Number(result.lastInsertRowid);
      if (replyTo != null) db.prepare("INSERT INTO TeamChatReply (messageId, replyTo) VALUES (?, ?)").run(id, replyTo);
      return { id, created: true };
    }
    const duplicate = db.prepare(`
      SELECT m.id FROM TeamChatMessage m LEFT JOIN TeamChatReply r ON r.messageId = m.id
      WHERE m.senderId = ? AND m.clientId = ? AND m.channel = ? AND m.body = ?
        AND m.recordKind IS ? AND m.recordId IS ? AND r.replyTo IS ?
    `).get(senderId, clientId, channel, body, record?.kind ?? null, record?.id ?? null, replyTo) as { id: number } | undefined;
    return duplicate ? { id: duplicate.id, created: false } : null;
  }).immediate();
}

export function markChatRead(userId: string, channel: string, id: number) {
  const db = database();
  return db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM TeamChatMessage WHERE channel = ? AND id = ?").get(channel, id)) return null;
    db.prepare(`
      INSERT INTO TeamChatRead (userId, channel, lastSeen) VALUES (?, ?, ?)
      ON CONFLICT(userId, channel) DO UPDATE SET lastSeen = max(lastSeen, excluded.lastSeen)
    `).run(userId, channel, id);
    return chatUnread(userId, [channel])[0];
  }).immediate();
}
