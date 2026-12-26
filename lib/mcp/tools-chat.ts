/** MCP tools: Team Chat (teammates only, never customers). */
import { randomUUID } from "node:crypto";
import * as chatRoute from "@/app/api/team-chat/route";
import { CHAT_MAX_MESSAGE } from "@/lib/team-chat-types";
import { S, ToolError, byName, must, pick, str, type Ctx, type Row, type Tool } from "./kit";

type View = { me: string; threads: { id: string; name: string; unread: number }[]; messages: Row[]; hasOlder: boolean };
const view = async (ctx: Ctx, query: Record<string, string | undefined> = {}) => must(await ctx.call(chatRoute.GET, "/api/team-chat", { query })) as View;
/** "" is the team room; anyone else must match exactly, so a message can't go to the wrong person */
async function peer(ctx: Ctx, v: unknown) {
  const { threads } = await view(ctx);
  return !str(v) ? threads[0] : byName(threads, str(v), "teammate");
}

export const CHAT_TOOLS: Tool[] = [
  {
    name: "read_team_chat", title: "Read Team Chat", app: null, readOnly: true,
    description: "Messages in the team room, or in the person's direct chat with a teammate, plus unread counts for every chat. Nothing is marked as read.",
    input: S.obj({ with: S.str("Teammate's full name or id (default: the team room)"), query: S.str("Only messages with this text"), before: S.int("Older messages: those before this message id") }),
    run: async (ctx, a) => {
      const p = await peer(ctx, a.with), v = await view(ctx, { with: p.id, q: str(a.query), before: str(a.before) });
      return { chat: p.name, has_older: v.hasOlder, unread: v.threads.filter((t) => t.unread).map((t) => ({ chat: t.name, unread: t.unread })),
        messages: v.messages.map((x) => ({ ...pick(x, ["id", "createdAt", "body"]), from: x.senderId === v.me ? "me" : x.senderName, ...(x.link ? { shared: (x.link as Row).label, url: ctx.origin + (x.link as Row).href } : {}) })) };
    },
  },
  {
    name: "send_team_message", title: "Send a Team Chat message", app: null, readOnly: false,
    description: "Post a message as the person, to the team room or to one teammate. It's delivered straight away and can't be taken back, so check the wording and who it's for first.",
    input: S.obj({ to: S.str("\"team\" for the team room, or a teammate's full name or id"), text: S.str("The message", { maxLength: CHAT_MAX_MESSAGE }) }, ["to", "text"]),
    run: async (ctx, a) => {
      if (!str(a.to)) throw new ToolError("Say who it's for: \"team\", or a teammate's name");
      const p = await peer(ctx, /^team( room)?$/i.test(str(a.to)) ? "" : a.to);
      const r = must(await ctx.call(chatRoute.POST, "/api/team-chat", { method: "POST", query: { with: p.id }, body: { clientId: randomUUID(), body: str(a.text) } })) as { id: number };
      return { sent: true, id: r.id, to: p.name };
    },
  },
];
