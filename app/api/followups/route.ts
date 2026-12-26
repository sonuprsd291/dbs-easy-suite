import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { seesAllLeads } from "@/lib/access";
import { baseFor } from "@/lib/app-url";
import { aiConfigured, aiError, aiLimited } from "@/lib/ai-assist";
import { FOLLOW_KINDS, canRecord, findFollowUp, followUpResults, followUpsFor, kindsFor, logFollowUp, writeDraft, type FollowKind } from "@/lib/followups";

/** GET ?kinds=invoice,quote → this person's follow-ups with the messages written so far, and (for people who see everything) whether it's helping. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!aiConfigured()) return NextResponse.json({ groups: [], results: null });
  const only = req.nextUrl.searchParams.get("kinds")?.split(",").filter((k): k is FollowKind => FOLLOW_KINDS.includes(k as FollowKind));
  const kinds = kindsFor(auth.user);
  return NextResponse.json({
    groups: followUpsFor(auth.user, only).filter((g) => g.total),
    results: kinds.length && seesAllLeads(auth.user) ? followUpResults(kinds.includes("invoice")) : null,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

/** POST { kind, id, action: "draft" | "check" | "sent" | "skip" }. "check" confirms it still needs a follow-up (not just paid or answered); "draft" writes the message ({ text }); "sent" and "skip" only record what the person did. */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const b = await req.json().catch(() => ({}));
  if (!FOLLOW_KINDS.includes(b.kind) || typeof b.id !== "string" || !["draft", "check", "sent", "skip"].includes(b.action)) return NextResponse.json({ error: "Nothing to do" }, { status: 400 });
  // Sending in the chat takes a lead off the list at once, so "sent" is checked against the record, not the list
  if (b.action === "sent") {
    if (!canRecord(auth.user, b.kind, b.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    logFollowUp({ kind: b.kind, id: b.id }, "sent", auth.user.id);
    return NextResponse.json({ ok: true });
  }
  const item = findFollowUp(auth.user, b.kind, b.id);
  if (!item) return NextResponse.json({ error: "This one no longer needs a follow-up" }, { status: 404 });
  if (b.action === "check") return NextResponse.json({ ok: true });
  if (b.action === "skip") { logFollowUp(item, "skip", auth.user.id); return NextResponse.json({ ok: true }); }
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  try { return NextResponse.json({ text: await writeDraft(item, baseFor(req)) }); }
  catch (e) { return NextResponse.json({ error: aiError(e) }, { status: 502 }); }
}
