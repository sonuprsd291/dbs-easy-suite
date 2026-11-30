import db, { type PublicUser } from "@/lib/db";
import { canSeeConversation } from "@/lib/access";
import { getComment, linkCommentLead } from "@/lib/social";
import { canSeeAll } from "@/lib/social-access";

/** Link a new lead to the Instagram/Messenger chat or the comment it was created from (Social inbox → Create lead) */
export function linkSocialSource(user: PublicUser, leadId: string, conversationId?: unknown, commentId?: unknown) {
  if (typeof conversationId === "string") {
    const conv = db.conversation.findById(conversationId);
    if (conv && !conv.leadId && canSeeConversation(user, conv)) db.conversation.linkLead(conv.id, leadId);
  }
  if (typeof commentId === "string" && canSeeAll(user)) {
    const c = getComment(commentId);
    if (c) linkCommentLead(c, leadId);
  }
}
