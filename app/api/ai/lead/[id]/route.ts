import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { visibleLead } from "@/lib/access";
import { aiConfigured, aiError, aiLimited } from "@/lib/ai-assist";
import { analyseLead, savedAnalysis } from "@/lib/lead-insights";

/** POST → a fresh AI read of the lead: summary, intent, score, temperature, signals, objections, risks, next step and a message to send. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  try {
    const r = await analyseLead(id);
    if (!r) return NextResponse.json({ error: "The AI couldn't read this lead. Try again." }, { status: 502 });
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}

/** GET → the last saved analysis (no AI call), or null. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!visibleLead(auth.user, id)) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  return NextResponse.json({ analysis: savedAnalysis(id) });
}

