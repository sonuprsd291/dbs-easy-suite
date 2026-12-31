import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { waNumber } from "@/lib/broadcast";
import { bad, requireWa } from "@/lib/wa-marketing";
import { consentCounts, isOptedOut, listConsent, setConsent } from "@/lib/wa-consent";

export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const q = req.nextUrl.searchParams;
  return NextResponse.json({ ...listConsent(q.get("status") === "out" ? "out" : "in", (q.get("q") ?? "").slice(0, 80)), counts: consentCounts() });
}

/**
 * { numbers: "98…, 97…" or a list, status: "in" | "out", note: how they agreed }. A pasted list never opts anyone back in
 * who said stop: that needs their own START, or one number at a time with `again: true`.
 */
export async function POST(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { numbers?: unknown; status?: string; note?: string; again?: boolean };
  if (b.status !== "in" && b.status !== "out") return bad("Pick opted in or opted out");
  const raw = (Array.isArray(b.numbers) ? b.numbers.map(String) : String(b.numbers ?? "").split(/[\n,;]+/)).map((x) => x.trim()).filter(Boolean);
  if (!raw.length) return bad("Enter at least one number");
  if (raw.length > 5000) return bad("Add up to 5,000 numbers at a time");
  const note = String(b.note ?? "").trim();
  if (b.status === "in" && !note) return bad("Say how they agreed, like “ticked the box on the enquiry form”. WhatsApp can ask for this");
  let saved = 0, wrong = 0, stopped = 0;
  for (const phone of new Set(raw.map((x) => waNumber(x)))) {
    if (!phone) { wrong = raw.filter((x) => !waNumber(x)).length; continue; }
    if (b.status === "in" && isOptedOut(phone) && !(b.again === true && raw.length === 1)) { stopped++; continue; }
    setConsent(phone, b.status, { source: raw.length > 1 ? "import" : "team", note, userId: g.user.id });
    saved++;
  }
  audit(g.user.id, `whatsapp.opt-${b.status}`, `${saved} number${saved === 1 ? "" : "s"}${note ? `: ${note.slice(0, 100)}` : ""}`);
  return NextResponse.json({ saved, wrong, stopped });
}
