import { after, connection, NextRequest, NextResponse } from "next/server";
import { isRateLimited, recordFailure, requireUser } from "@/lib/auth";
import db, { toPublicUser, type PublicUser } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { notify } from "@/lib/notifications";
import { canUseTeamChat, chatRecordLink } from "@/lib/team-chat-access";
import { chatChannel, chatPage, chatReactions, chatUnread, markChatRead, saveChatMessage, setChatReaction } from "@/lib/team-chat-db";
import { CHAT_MAX_MESSAGE, CHAT_REACTIONS, CHAT_SEARCH_LIMIT, chatHref, chatPreview, chatRecord } from "@/lib/team-chat-types";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const groupKey = (peer: string) => `team-chat:${peer}`;

function authorize(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  const modules = enabledModules();
  if (!canUseTeamChat(auth.user, modules)) return { error: fail("Team Chat requires access to a workspace app.", 403) };
  return { user: auth.user, modules };
}

function chatPeers(user: PublicUser, modules: readonly string[]) {
  return db.user.findAll()
    .filter(peer => peer.active && peer.id !== user.id && canUseTeamChat(toPublicUser(peer), modules))
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function cursor(value: string | null) {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n > 0 && Number.isSafeInteger(n) ? n : undefined;
}

export async function GET(req: NextRequest) {
  await connection();
  const auth = authorize(req);
  if ("error" in auth) return auth.error;
  const { user, modules } = auth;
  const query = req.nextUrl.searchParams;
  const peer = query.get("with") ?? "";
  const before = cursor(query.get("before"));
  const threads = [{ id: "", name: "Team room" }, ...chatPeers(user, modules)];
  if (!threads.some(thread => thread.id === peer)) return fail("Conversation unavailable.", 404);
  const channel = chatChannel(user.id, peer);
  const search = query.get("q")?.trim().slice(0, CHAT_SEARCH_LIMIT) ?? "";
  const page = chatPage(channel, before, search);
  const reactions = chatReactions(user.id, page.messages.map(message => message.id));
  const share = chatRecord(query.get("share"), query.get("record"));
  const unread = chatUnread(user.id, threads.map(thread => chatChannel(user.id, thread.id)));
  return NextResponse.json({
    me: user.id,
    threads: threads.map((thread, index) => ({ ...thread, unread: unread[index] })),
    messages: page.messages.map(({ recordKind, recordId, replyId, replyBody, replyAuthor, ...message }) => {
      const record = chatRecord(recordKind, recordId);
      return {
        ...message,
        link: record ? chatRecordLink(user, modules, record) : null,
        reply: replyId != null ? { id: replyId, senderName: replyAuthor ?? "Former teammate", preview: chatPreview(replyBody ?? "") } : null,
        reactions: reactions.get(message.id) ?? [],
      };
    }),
    hasOlder: page.more,
    shared: share ? chatRecordLink(user, modules, share) : null,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const auth = authorize(req);
  if ("error" in auth) return auth.error;
  const { user, modules } = auth;
  const peerId = req.nextUrl.searchParams.get("with") ?? "";
  if (peerId && !chatPeers(user, modules).some(peer => peer.id === peerId)) return fail("Conversation unavailable.", 404);

  const input = await req.json().catch(() => null);
  const body = typeof input?.body === "string" ? input.body.trim() : "";
  if (body.length > CHAT_MAX_MESSAGE || typeof input?.clientId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.clientId)) {
    return fail("Enter a valid message.", 400);
  }
  const record = chatRecord(input?.record?.kind, input?.record?.id);
  if (input?.record != null && (!record || !chatRecordLink(user, modules, record))) return fail("That record is unavailable.", 404);
  if (!body && !record) return fail("Write a message or share a record.", 400);

  const replyTo = input?.replyTo ?? null;
  if (replyTo !== null && (typeof replyTo !== "number" || !Number.isSafeInteger(replyTo) || replyTo < 1)) {
    return fail("Invalid reply target.", 400);
  }
  const rateKey = `team-chat|${user.id}`;
  if (isRateLimited(rateKey, 300)) return fail("Too many messages. Try again later.", 429);
  const saved = saveChatMessage(chatChannel(user.id, peerId), user.id, input.clientId, body, record, replyTo);
  if (!saved) return fail("That message has already been sent with different content.", 409);
  if ("missingReply" in saved) return fail("Reply target unavailable.", 404);
  if (saved.created) recordFailure(rateKey);
  if (saved.created && peerId) {
    const delivery = notify([peerId], {
      kind: "team-chat", title: "New Team Chat message", body: user.name,
      url: chatHref(user.id), group: groupKey(user.id),
    });
    after(() => delivery);
  }
  return NextResponse.json({ id: saved.id }, { status: saved.created ? 201 : 200 });
}

export async function PATCH(req: NextRequest) {
  const auth = authorize(req);
  if ("error" in auth) return auth.error;
  const { user, modules } = auth;
  const peer = req.nextUrl.searchParams.get("with") ?? "";
  if (peer && !chatPeers(user, modules).some(person => person.id === peer)) return fail("Conversation unavailable.", 404);
  const input = await req.json().catch(() => null);
  if (typeof input?.id !== "number" || !Number.isSafeInteger(input.id) || input.id < 1) return fail("Invalid read position.", 400);

  const channel = chatChannel(user.id, peer);
  if (input.action === "reaction") {
    const reaction = CHAT_REACTIONS.find(item => item.emoji === input.emoji);
    if (!reaction || typeof input.selected !== "boolean") return fail("Invalid reaction.", 400);
    const key = `team-chat-reaction|${user.id}`;
    if (isRateLimited(key, 300)) return fail("Too many reactions. Try again later.", 429);
    const reactions = setChatReaction(channel, user.id, input.id, reaction.emoji, input.selected);
    if (!reactions) return fail("Message unavailable.", 404);
    recordFailure(key);
    return NextResponse.json({ reactions });
  }
  if (input.action !== undefined) return fail("Invalid chat action.", 400);

  const unread = markChatRead(user.id, channel, input.id);
  if (unread === null) return fail("Message unavailable.", 404);
  if (peer && unread === 0) db.notification.markGroupRead(user.id, groupKey(peer));
  return NextResponse.json({ unread });
}
