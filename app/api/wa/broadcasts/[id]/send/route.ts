import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { cancelBroadcast, fillFor, startWorker, waNumber } from "@/lib/broadcast";
import { getWAConfig } from "@/lib/config";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { bad, broadcasts, notFound, notReady, requireWa, start } from "@/lib/wa-marketing";

/** { action: "test" (to) | "send" | "schedule" (at) | "unschedule" | "pause" | "resume" | "stop" } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = broadcasts.get((await params).id);
  if (!b) return notFound();
  const v = (await req.json().catch(() => ({}))) as { action?: string; to?: string; at?: string };
  const c = getWAConfig();
  if (["test", "send", "schedule", "resume"].includes(v.action ?? "") && !(c.phoneNumberId && c.accessToken)) return bad("WhatsApp isn't connected yet. An admin can add it in Settings → WhatsApp.");
  const done = (extra: Record<string, unknown> = {}) => { if (v.action !== "test") audit(g.user.id, `whatsapp.broadcast.${v.action}`, b.name); return NextResponse.json({ ok: true, ...extra }); };

  switch (v.action) {
    case "test": {
      const phone = waNumber(v.to);
      if (!phone) return bad("Enter a WhatsApp number, with the country code if it isn't Indian");
      if (!b.template.name) return bad("Pick an approved template first");
      const who = { name: g.user.name, company: null, phone };
      const paramsNow = b.template.params.map((p) => fillFor(p, who));
      const r = await sendWhatsAppText(phone, `[Template ${b.template.name}] ${paramsNow.join(" | ")}`, { ...b.template, params: paramsNow }, undefined, "broadcast");
      return r.ok ? done() : bad(`WhatsApp didn't take it: ${r.error}`, 502);
    }
    case "send": {
      const r = start(b.id, ["draft", "scheduled"]);
      return "error" in r ? bad(r.error) : done(r);
    }
    case "schedule": {
      const at = Date.parse(v.at ?? "");
      if (!Number.isFinite(at) || at < Date.now()) return bad("Pick a time in the future");
      if (at > Date.now() + 366 * 864e5) return bad("Pick a time within a year");
      const why = notReady(b);
      if (why) return bad(why);
      return broadcasts.move(b.id, ["draft", "scheduled"], "scheduled", { scheduledAt: new Date(at).toISOString() }) ? done() : bad("This broadcast has already gone", 409);
    }
    case "unschedule": return broadcasts.move(b.id, ["scheduled"], "draft") ? done() : bad("It isn't scheduled any more", 409);
    case "pause": return broadcasts.move(b.id, ["sending"], "paused") ? done() : bad("It isn't sending any more", 409);
    case "resume": {
      if (!broadcasts.move(b.id, ["paused"], "sending")) return bad("It isn't paused", 409);
      startWorker(b.id);
      return done();
    }
    case "stop": {
      if (b.status === "paused") broadcasts.move(b.id, ["paused"], "sending");
      cancelBroadcast(b.id);
      return done();
    }
  }
  return bad("Unknown action");
}
