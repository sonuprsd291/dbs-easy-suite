import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { visibleLead } from "@/lib/access";
import { getComment, linkCommentLead, replyPrivate, replyPublic, setCommentStatus, setHidden, socialOn } from "@/lib/social";
import { canSeeAll } from "@/lib/social-access";

/** { action: "reply" | "private" | "hide" | "unhide" | "done" | "open" | "link", text?, leadId? } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!socialOn() || !canSeeAll(auth.user)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await params;
  const c = getComment(id);
  if (!c) return NextResponse.json({ error: "Comment not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { action?: string; text?: unknown; leadId?: unknown };
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 2000) : "";
  try {
    switch (b.action) {
      case "reply":
        if (!text) return NextResponse.json({ error: "Write a reply first" }, { status: 400 });
        await replyPublic(c, text, auth.user.id); audit(auth.user.id, "social.comment.reply", c.commentId);
        return NextResponse.json({ ok: true });
      case "private": {
        if (!text) return NextResponse.json({ error: "Write a message first" }, { status: 400 });
        const r = await replyPrivate(c, text, auth.user.id); audit(auth.user.id, "social.comment.dm", c.commentId);
        return NextResponse.json({ ok: true, ...r });
      }
      case "hide": case "unhide":
        await setHidden(c, b.action === "hide"); audit(auth.user.id, `social.comment.${b.action}`, c.commentId);
        return NextResponse.json({ ok: true });
      case "done": case "open":
        setCommentStatus(c.id, b.action); return NextResponse.json({ ok: true });
      case "link": {
        // Create lead (or pick one) in the Comments tab links the commenter to it
        const lead = visibleLead(auth.user, typeof b.leadId === "string" ? b.leadId : null);
        if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
        linkCommentLead(c, lead.id); audit(auth.user.id, "social.comment.link", c.commentId);
        return NextResponse.json({ ok: true, leadId: lead.id });
      }
      default: return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not reach Meta" }, { status: 502 });
  }
}
