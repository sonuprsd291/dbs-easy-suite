import { NextRequest, NextResponse } from "next/server";
import { emailSettings, saveEmailSettings } from "@/lib/email-db";
import { requireEmail } from "@/lib/email-api";

export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  return NextResponse.json({ settings: emailSettings() });
}
export async function PUT(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const cur = emailSettings();
  const s = {
    footer: typeof b.footer === "string" ? b.footer.slice(0, 1000) : cur.footer,
    address: typeof b.address === "string" ? b.address.slice(0, 300) : cur.address,
    trackOpens: b.trackOpens === undefined ? cur.trackOpens : !!b.trackOpens,
    trackClicks: b.trackClicks === undefined ? cur.trackClicks : !!b.trackClicks,
    maxPerWeek: b.maxPerWeek === undefined ? cur.maxPerWeek : Math.max(0, Math.min(50, Math.round(Number(b.maxPerWeek) || 0))),
    newLeads: b.newLeads === undefined ? cur.newLeads : !!b.newLeads,
  };
  saveEmailSettings(s);
  return NextResponse.json({ settings: s });
}
