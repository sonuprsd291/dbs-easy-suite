import { getDb } from "@/lib/db";
import type { ChatRecord, ChatRecordKind } from "@/lib/team-chat-types";

type StoredMessage = {
  id: number;
  senderId: string | null;
  senderName: string;
  body: string;
  createdAt: string;
  recordKind: ChatRecordKind | null;
  recordId: string | null;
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

export function chatPage(channel: string, before?: number) {
  const condition = before ? "AND m.id < ?" : "";
  const rows = database().prepare(`
    SELECT m.id, u.id AS senderId, coalesce(u.name, 'Former teammate') AS senderName,
      m.body, m.createdAt, m.recordKind, m.recordId
    FROM TeamChatMessage m LEFT JOIN User u ON u.id = m.senderId
    WHERE m.channel = ? ${condition} ORDER BY m.id DESC LIMIT ?
  `).all(channel, ...(before ? [before] : []), PAGE_SIZE + 1) as StoredMessage[];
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

export function saveChatMessage(channel: string, senderId: string, clientId: string, body: string, record: ChatRecord | null) {
  const db = database();
  const result = db.prepare(`
    INSERT INTO TeamChatMessage (channel, senderId, clientId, body, createdAt, recordKind, recordId)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(senderId, clientId) DO NOTHING
  `).run(channel, senderId, clientId, body, new Date().toISOString(), record?.kind ?? null, record?.id ?? null);
  if (result.changes) return { id: Number(result.lastInsertRowid), created: true };
  const duplicate = db.prepare(`
    SELECT id FROM TeamChatMessage WHERE senderId = ? AND clientId = ? AND channel = ?
      AND body = ? AND recordKind IS ? AND recordId IS ?
  `).get(senderId, clientId, channel, body, record?.kind ?? null, record?.id ?? null) as { id: number } | undefined;
  return duplicate ? { id: duplicate.id, created: false } : null;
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
