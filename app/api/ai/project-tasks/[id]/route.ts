import { NextRequest, NextResponse } from "next/server";
import { listTasks } from "@/lib/projects-db";
import { notFound, requireProjectsUser, visibleProject } from "@/lib/projects-api";
import { aiConfigured, aiError, aiJson, aiLimited } from "@/lib/ai-assist";
import { aboutBusiness } from "@/lib/ai-knowledge";
import { str } from "@/lib/ai-upload";

const PRI = ["low", "normal", "high", "urgent"];

/** POST { brief } → { tasks: [{ title, description, priority, days }] }: a task list for this project from a brief. Nothing is saved. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  const p = visibleProject(auth.user, (await params).id);
  if (!p) return notFound();
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  const brief = typeof b.brief === "string" ? b.brief.trim().slice(0, 6000) : "";
  if (brief.length < 10) return NextResponse.json({ error: "Write a few lines about the work first" }, { status: 400 });
  const have = listTasks({ projectId: p.id }).map((t) => `- ${t.title}`).slice(0, 60).join("\n");
  try {
    const r = await aiJson<{ tasks?: Record<string, unknown>[] }>(
      `${aboutBusiness()}Break this work into a practical task list for the team. 4 to 15 tasks, in the order they should be done. Each task is one clear action someone can finish.
Reply as {"tasks": [{"title": "short imperative title, under 80 characters", "description": "1-2 lines of detail or empty", "priority": "low|normal|high|urgent", "days": days from today it should be done by, as a whole number}]}
Don't repeat tasks the project already has.`,
      `Project: ${p.name}${p.clientName ? ` for ${p.clientName}` : ""}${p.description ? `\nAbout: ${p.description.slice(0, 1000)}` : ""}${have ? `\nTasks it already has:\n${have}` : ""}\n\nBrief:\n${brief}`, undefined, 2500);
    const tasks = (r?.tasks ?? []).map((t) => ({
      title: str(t.title, 120), description: str(t.description, 500),
      priority: PRI.includes(str(t.priority, 10)) ? str(t.priority, 10) : "normal",
      days: Math.min(365, Math.max(0, Math.round(Number(t.days) || 0))),
    })).filter((t) => t.title).slice(0, 20);
    if (!tasks.length) return NextResponse.json({ error: "The AI couldn't make tasks from that. Add more detail." }, { status: 502 });
    return NextResponse.json({ tasks });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
