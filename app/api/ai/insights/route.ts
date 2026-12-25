import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { seesAllLeads } from "@/lib/access";
import { aiConfigured, aiError, aiLimited } from "@/lib/ai-assist";
import { buildInsights, insightsHistory } from "@/lib/lead-insights";

/** GET → the weekly AI sales reports (newest first). POST { days } → make one now. For people who see all leads. */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!seesAllLeads(auth.user)) return NextResponse.json({ error: "Only for people who see all leads" }, { status: 403 });
  return NextResponse.json({ reports: insightsHistory(), aiReady: aiConfigured() });
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  if (!seesAllLeads(auth.user)) return NextResponse.json({ error: "Only for people who see all leads" }, { status: 403 });
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id, 6)) return NextResponse.json({ error: "That's a lot of reports. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({})) as { days?: number };
  const days = [7, 30, 90].includes(Number(b.days)) ? Number(b.days) : 7;
  try {
    const r = await buildInsights(days);
    return r ? NextResponse.json(r) : NextResponse.json({ error: "The AI couldn't write the report. Try again." }, { status: 502 });
  } catch (e) {
    return NextResponse.json({ error: aiError(e) }, { status: 502 });
  }
}
