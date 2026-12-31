import { isMailConfigured } from "@/lib/mailer";
import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { clientIp } from "@/lib/auth";
import { publicRateLimited } from "@/lib/inbound";
import { getBrand } from "@/lib/config";
import { book, bookingSlots, calOn, cleanAnswers } from "@/lib/calendar-api";
import { cleanTrack } from "@/lib/booking-track";
import { bookingTypes } from "@/lib/calendar-db";
import { addDays, isDate, todayIst } from "@/lib/calendar-time";

/**
 * A public booking page (no login): the page's details and its open times, and booking one.
 * Only what the customer needs leaves the server: no host names or other meetings.
 */
type Ctx = { params: Promise<{ slug: string }> };
const live = async (params: Ctx["params"]) => {
  if (!calOn()) return null;
  const t = bookingTypes.bySlug((await params).slug);
  return t && t.active ? t : null;
};

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const t = await live(params);
  if (!t) return NextResponse.json({ error: "This booking page isn't available" }, { status: 404 });
  const today = todayIst();
  const asked = req.nextUrl.searchParams.get("from");
  const from = isDate(asked) && asked > today ? asked : today;
  const days = Math.max(1, Math.min(42, Number(req.nextUrl.searchParams.get("days")) || 7));
  const last = addDays(today, t.maxDays);
  const slots = from > last ? [] : await bookingSlots(t, from, Math.min(days, Math.max(1, Math.round((Date.parse(last) - Date.parse(from)) / 864e5) + 1)));
  const brand = getBrand();
  const hosts = t.hosts.map((h) => db.user.findById(h)?.name).filter(Boolean) as string[];
  return NextResponse.json({
    brand: { name: brand.name, color: brand.color, logo: brand.logoUrl || null },
    type: { name: t.name, description: t.description, duration: t.duration, location: t.location, video: !!t.link, color: t.color, askPhone: t.askPhone, questions: t.questions, host: hosts.length === 1 ? hosts[0] : null },
    today, last, from, days: slots.map((d) => ({ date: d.date, slots: d.slots.map((s) => s.at) })),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const t = await live(params);
  if (!t) return NextResponse.json({ error: "This booking page isn't available" }, { status: 404 });
  if (publicRateLimited(`book:${clientIp(req)}`, 8)) return NextResponse.json({ error: "Too many tries. Please wait a few minutes and try again." }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.website) return NextResponse.json({ ok: true }); // honeypot: pretend it worked
  const s = (k: string, n: number) => (typeof b[k] === "string" ? (b[k] as string).trim().slice(0, n) : "");
  const name = s("name", 120), email = s("email", 200).toLowerCase(), phone = s("phone", 30), notes = s("notes", 1000);
  if (!name) return NextResponse.json({ error: "Please enter your name" }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Please enter a valid email so we can send the details" }, { status: 400 });
  if (t.askPhone && phone.replace(/\D/g, "").length < 7) return NextResponse.json({ error: "Please enter your phone number" }, { status: 400 });
  const c = cleanAnswers(t, b.answers);
  if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
  const r = await book(t, s("at", 40), { name, email, phone: phone || null, notes: notes || null, answers: c.answers }, { ip: clientIp(req), userAgent: req.headers.get("user-agent"), track: cleanTrack(b.track) });
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 409 });
  return NextResponse.json({ ok: true, start: r.event.startAt, end: r.event.endAt, manage: `/b/x/${r.event.guestToken}`, location: r.event.location, link: r.event.link, emailed: isMailConfigured() });
}
