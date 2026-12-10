import { NextRequest, NextResponse } from "next/server";
import { mailboxes, threads } from "@/lib/email-db";
import { myMailboxes, requireEmail } from "@/lib/email-api";

/** The inbox list. ?box=<id> &f=open|mine|unassigned|closed|all &q= &offset= */
export async function GET(req: NextRequest) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const sp = req.nextUrl.searchParams;
  const mine = myMailboxes(g.user);
  const box = sp.get("box");
  const ids = box && box !== "all" ? mine.filter((m) => m.id === box).map((m) => m.id) : mine.map((m) => m.id);
  const f = sp.get("f") ?? "open";
  const list = threads.list({
    mailboxIds: ids, status: f === "closed" ? "closed" : f === "all" ? "all" : "open",
    assigned: f === "mine" ? g.user.id : f === "unassigned" ? "none" : null,
    q: (sp.get("q") ?? "").trim().slice(0, 100) || undefined, offset: Math.max(0, Number(sp.get("offset")) || 0), limit: 50,
  });
  const names = Object.fromEntries(mailboxes.all().map((m) => [m.id, m.name]));
  return NextResponse.json({ threads: list.map((t) => ({ ...t, mailboxName: names[t.mailboxId] ?? "" })), counts: threads.counts(ids, g.user.id) });
}
