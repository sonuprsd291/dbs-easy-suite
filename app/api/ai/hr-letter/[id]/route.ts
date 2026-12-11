import { NextRequest, NextResponse } from "next/server";
import { staff } from "@/lib/hr-db";
import { monthlyGross } from "@/lib/hr-pay";
import { notFound, requireHr } from "@/lib/hr-api";
import { getSeller } from "@/lib/invoice-db";
import { getBrand } from "@/lib/config";
import { aiConfigured, aiError, aiLimited, aiText } from "@/lib/ai-assist";

const HR_LETTERS = {
  offer: "an offer letter",
  appointment: "an appointment letter with role, joining date, salary, probation of 3 months and notice period of 30 days",
  increment: "a salary increment letter (leave the new salary as [new salary] for the manager to fill in)",
  experience: "an experience certificate",
  relieving: "a relieving letter",
  salary: "a salary certificate addressed To Whom It May Concern",
  warning: "a polite but clear warning letter about attendance and punctuality",
} as const;

const rs = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/** POST { kind, note? } → { letter }: a draft HR letter for this staff member, on company details. Managers only; nothing is saved. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireHr(req, "manage");
  if ("error" in auth) return auth.error;
  const e = staff.get((await params).id);
  if (!e) return notFound();
  if (!aiConfigured()) return NextResponse.json({ error: "Add an AI model in Settings → AI" }, { status: 400 });
  if (aiLimited(auth.user.id)) return NextResponse.json({ error: "That's a lot of AI requests. Wait a few minutes." }, { status: 429 });
  const b = await req.json().catch(() => ({}));
  const kind = (typeof b.kind === "string" && b.kind in HR_LETTERS ? b.kind : "offer") as keyof typeof HR_LETTERS;
  const s = getSeller();
  const gross = monthlyGross(e.salary);
  const facts = [
    `Company: ${s.name || getBrand().name}${s.address ? `, ${s.address}` : ""}`,
    `Employee: ${e.name}${e.code ? ` (code ${e.code})` : ""}, ${e.gender === "female" ? "Ms." : e.gender === "male" ? "Mr." : ""}`.trim(),
    `Designation: ${e.designation || "[designation]"}${e.department ? `, ${e.department}` : ""}`,
    `Joined: ${e.joinedOn || "[joining date]"}${e.leftOn ? ` · Last day: ${e.leftOn}` : ""}`,
    gross ? `Monthly gross salary: ${rs(gross)} (basic ${rs(e.salary.basic)}, HRA ${rs(e.salary.hra)}${e.salary.allowances.map((a) => `, ${a.name} ${rs(a.amount)}`).join("")}); yearly CTC about ${rs(gross * 12)}` : "Salary: [salary]",
    `Today: ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}`,
    typeof b.note === "string" && b.note.trim() ? `Manager's note: ${b.note.trim().slice(0, 500)}` : "",
  ].filter(Boolean).join("\n");
  try {
    const letter = await aiText(`Write ${HR_LETTERS[kind]} for an Indian company, in formal Indian business English. Plain text with line breaks: date, employee name, subject line, body, and a sign-off "For ${s.name || getBrand().name}" with "Authorised Signatory". Use only the facts given; put anything missing in [square brackets] for the manager to fill in. No markdown.`, facts, 1500);
    return NextResponse.json({ letter });
  } catch (err) {
    return NextResponse.json({ error: aiError(err) }, { status: 502 });
  }
}
