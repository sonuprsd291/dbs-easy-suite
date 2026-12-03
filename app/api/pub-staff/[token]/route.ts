import { NextRequest, NextResponse, connection } from "next/server";
import { clientIp } from "@/lib/auth";
import { enabledModules } from "@/lib/licence";
import { leave, payroll, punch, staff } from "@/lib/hr-db";
import { selfView, shapeAtt } from "@/lib/hr-views";
import { checkLeave, companyName, tellLeave } from "@/lib/hr-api";

/**
 * A staff member's private link (no login): punch in/out, ask for leave, see their payslips.
 * The secret link is the credential; making a new one in HR stops the old one.
 */
type Ctx = { params: Promise<{ token: string }> };
const who = async (params: Ctx["params"]) => (enabledModules().includes("hr") ? staff.byToken((await params).token) : null);
const gone = () => NextResponse.json({ error: "This link isn't active any more. Ask HR for a new one." }, { status: 404 });
const ns = { headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } };

export async function GET(req: NextRequest, { params }: Ctx) {
  await connection();
  const e = await who(params);
  if (!e) return gone();
  const slipId = req.nextUrl.searchParams.get("payslip");
  if (slipId) {
    const p = payroll.slip(slipId);
    const run = p && payroll.get(p.runId);
    if (!p || p.employeeId !== e.id || !run || run.status === "draft") return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ slip: p, run: { month: run.month, status: run.status }, company: companyName() }, ns);
  }
  return NextResponse.json({ linked: true, ...selfView(e) }, ns);
}

/** { action: "punch", lat, lng, accuracy, photo } · { action: "leave", typeId, fromDate, toDate, half, reason } · { action: "cancel", id } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const e = await who(params);
  if (!e) return gone();
  const b = await req.json().catch(() => ({}));
  if (b.action === "punch") {
    const r = punch(e, b, clientIp(req));
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ did: r.did, today: shapeAtt(r.att) });
  }
  if (b.action === "leave") {
    const r = checkLeave(b, e.id);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
    const l = leave.create({ ...r.value, employeeId: e.id, createdBy: null });
    tellLeave(l, "new");
    return NextResponse.json({ leave: l });
  }
  if (b.action === "cancel") {
    const l = typeof b.id === "string" ? leave.get(b.id) : null;
    if (!l || l.employeeId !== e.id) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (l.status !== "pending") return NextResponse.json({ error: "Ask HR to cancel leave that's already approved" }, { status: 400 });
    return NextResponse.json({ leave: leave.decide(l.id, "cancelled", null) });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
