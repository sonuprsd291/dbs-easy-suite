export interface InboxLead { id: string; name: string; company: string | null; phone?: string | null; assignedTo?: string | null; branchId?: string | null }

export interface InboxMessage {
  /** Why WhatsApp didn't deliver it */
  error?: string | null;
  id: string;
  waMessageId?: string | null;
  replyToWaId?: string | null;
  /** note = a private team note */
  direction: "inbound" | "outbound" | "note";
  type: string;
  /** user id, "auto", "broadcast" or "sequence" */
  sentBy?: string | null;
  reaction?: string | null;
  theirReaction?: string | null;
  body: string | null;
  /** a voice note's words */
  transcript?: string | null;
  status: string;
  createdAt: string;
  mediaMime?: string | null;
  mediaName?: string | null;
  mediaSize?: number | null;
  mediaState?: "pending" | "ready" | "failed" | null;
}

const AVATAR_COLORS = [
  "bg-indigo-500", "bg-emerald-500", "bg-rose-500", "bg-amber-500",
  "bg-sky-500", "bg-violet-500", "bg-teal-500", "bg-fuchsia-500",
];

/** Stable color per contact so the same person always looks the same. */
export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function initial(nameOrPhone: string): string {
  const c = nameOrPhone.replace(/^\+/, "").trim().charAt(0);
  return (c || "?").toUpperCase();
}

export function formatPhone(p: string): string {
  const d = p.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return p.startsWith("+") ? p : `+${p}`;
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }).toLowerCase();
}

/** Conversation-list timestamp: time today, "Yesterday", else a date. */
export function listTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return clockTime(iso);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return "Today";
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** WhatsApp only allows free-form replies for 24h after the customer's last message. */
export function replyWindow(messages: InboxMessage[], lastInboundAt?: string | null): { open: boolean; msLeft: number } {
  // The server's lastInboundAt leaves out messages that don't open the window (null = none that do)
  const lastIn = lastInboundAt !== undefined ? lastInboundAt : [...messages].reverse().find((m) => m.direction === "inbound")?.createdAt;
  if (!lastIn) return { open: false, msLeft: 0 };
  const msLeft = new Date(lastIn).getTime() + 24 * 3600 * 1000 - Date.now();
  return { open: msLeft > 0, msLeft: Math.max(0, msLeft) };
}

export function formatLeft(ms: number): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

/** Preview text for non-text messages. */
export function messageText(m: { type: string; body: string | null }): string {
  if (m.body) return m.body;
  const labels: Record<string, string> = {
    image: "📷 Photo", video: "🎥 Video", audio: "🎤 Voice message", document: "📄 Document",
    sticker: "Sticker", location: "📍 Location", contacts: "👤 Contact",
  };
  return labels[m.type] ?? "Unsupported message";
}

export function formatSize(n: number | null | undefined): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
