export type ChatRecordKind = "lead" | "project" | "project-task" | "invoice";
export type ChatRecord = { kind: ChatRecordKind; id: string };
export type ChatLink = { href: string; label: string };
export type ChatThread = { id: string; name: string; unread: number };
export type ChatMessage = {
  id: number;
  senderId: string | null;
  senderName: string;
  body: string;
  createdAt: string;
  link: ChatLink | null;
};
export type ChatView = {
  me: string;
  threads: ChatThread[];
  messages: ChatMessage[];
  hasOlder: boolean;
  shared: ChatLink | null;
};

export const CHAT_MAX_MESSAGE = 4000;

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
