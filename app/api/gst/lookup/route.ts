import { NextRequest, NextResponse, connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { findInRecords, gstConfigured, lookupGstin, saveToCache } from "@/lib/gst-lookup";
import { decodeGstin, parsePortalText } from "@/lib/gst-decode";

const hits = new Map<string, number[]>();
function limited(id: string) {
  const now = Date.now(), mine = (hits.get(id) ?? []).filter((t) => now - t < 60_000);
  if (mine.length >= 30) return NextResponse.json({ error: "Too many lookups. Wait a minute and try again." }, { status: 429 });
  hits.set(id, [...mine, now]);
  return null;
}

/**
 * ?check=1 → is a paid GST API set up.
 * ?gstin=…&free=1 → free checks: what the GSTIN says (state, PAN, kind) plus a match in your own records.
 * ?gstin=… → the registered details from the GST API (any signed-in person; 30 a minute each). ?fresh=1 skips the saved copy.
 */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const p = req.nextUrl.searchParams;
  if (p.get("check") === "1") return NextResponse.json({ configured: gstConfigured() });
  const stop = limited(auth.user.id);
  if (stop) return stop;
  const gstin = p.get("gstin") ?? "";
  if (p.get("free") === "1") {
    const info = decodeGstin(gstin);
    return NextResponse.json({ info, record: info.ok ? findInRecords(gstin) : null });
  }
  const r = await lookupGstin(gstin, { fresh: p.get("fresh") === "1" && auth.user.role === "admin" });
  return r.ok ? NextResponse.json({ ...r.data, cached: r.cached }) : NextResponse.json({ error: r.error }, { status: r.status });
}

/** { gstin, text } → details read from text copied off the GST portal's search page (free). */
export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const stop = limited(auth.user.id);
  if (stop) return stop;
  const b = await req.json().catch(() => ({})) as { gstin?: unknown; text?: unknown };
  const gstin = typeof b.gstin === "string" ? b.gstin : "", text = typeof b.text === "string" ? b.text.slice(0, 20_000) : "";
  const info = decodeGstin(gstin);
  if (!info.ok) return NextResponse.json({ error: info.error }, { status: 400 });
  const d = parsePortalText(text, gstin);
  if (!d) return NextResponse.json({ error: "Couldn't find the business name in that text. On the GST portal, select everything from \"Legal Name of Business\" to the address, copy and paste it here." }, { status: 400 });
  const shown = text.toUpperCase().replace(/\s/g, "");
  if (/\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]/.test(shown) && !shown.includes(info.gstin)) return NextResponse.json({ error: "That text is for a different GSTIN." }, { status: 400 });
  saveToCache(d);
  return NextResponse.json(d);
}
