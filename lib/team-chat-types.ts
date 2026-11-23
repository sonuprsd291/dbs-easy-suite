export type ChatRecordKind = "lead" | "project" | "project-task" | "invoice";
export type ChatRecord = { kind: ChatRecordKind; id: string };
export type ChatLink = { href: string; label: string };
export type ChatThread = { id: string; name: string; unread: number };
export const CHAT_REACTIONS = [
  { emoji: "👍", label: "Thumbs up" }, { emoji: "❤️", label: "Heart" }, { emoji: "😂", label: "Laugh" },
  { emoji: "🎉", label: "Celebrate" }, { emoji: "👀", label: "Eyes" }, { emoji: "✅", label: "Check mark" },
] as const;
export type ChatEmoji = typeof CHAT_REACTIONS[number]["emoji"];
export type ChatReaction = { emoji: ChatEmoji; count: number; mine: 0 | 1 };
export type ChatReply = { id: number; senderName: string; preview: string };

export type ChatMessage = {
  id: number;
  senderId: string | null;
  senderName: string;
  body: string;
  createdAt: string;
  link: ChatLink | null;
  reply: ChatReply | null;
  reactions: ChatReaction[];
};
export type ChatView = {
  me: string;
  threads: ChatThread[];
  messages: ChatMessage[];
  hasOlder: boolean;
  shared: ChatLink | null;
};

export const CHAT_MAX_MESSAGE = 4000;
export const CHAT_SEARCH_LIMIT = 120;
export const chatPreview = (body: string) => body.trim().replace(/\s+/g, " ").slice(0, 180) || "Shared record";

export function chatRecord(kind: unknown, id: unknown): ChatRecord | null {
  if (kind !== "lead" && kind !== "project" && kind !== "project-task" && kind !== "invoice") return null;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
  return { kind, id };
}

export function chatHref(thread = "", record?: ChatRecord | null) {
  const params = new URLSearchParams();
  if (thread) params.set("with", thread);
  if (record) {
    params.set("share", record.kind);
    params.set("record", record.id);
  }
  const query = params.toString();
  return query ? `/team-chat?${query}` : "/team-chat";
}
