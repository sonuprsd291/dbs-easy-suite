import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getServices, getStages, setServices, setStages, type Service, type Stage } from "@/lib/projects-db";
import { projectsOn } from "@/lib/projects-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ stages: getStages(), services: getServices() });
}

/** { stages: [{ id?, name, done }] } — the task columns, in order. */
export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  if (!projectsOn()) return NextResponse.json({ error: "Projects is switched off" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  // { services: [{ id?, name }] } — what tasks can be tagged with (empty list = off)
  if (body.services !== undefined) {
    if (!Array.isArray(body.services) || body.services.length > 20) return NextResponse.json({ error: "Have up to 20 services" }, { status: 400 });
    const used = new Set<string>(), clean: Service[] = [];
    for (const s of body.services) {
      const name = typeof s?.name === "string" ? s.name.trim().slice(0, 40) : "";
      if (!name) return NextResponse.json({ error: "Every service needs a name" }, { status: 400 });
      let id = typeof s?.id === "string" && /^[a-z0-9_-]{1,40}$/.test(s.id) ? s.id : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "service";
      while (used.has(id)) id += "-2";
      used.add(id); clean.push({ id, name });
    }
    setServices(clean);
    audit(auth.user.id, "projects.services", clean.map((s) => s.name).join(", ") || "(none)");
    return NextResponse.json({ stages: getStages(), services: getServices() });
  }
  const { stages } = body;
  if (!Array.isArray(stages) || stages.length < 2 || stages.length > 10) return NextResponse.json({ error: "Have between 2 and 10 columns" }, { status: 400 });
  const used = new Set<string>();
  const clean: Stage[] = [];
  for (const s of stages) {
    const name = typeof s?.name === "string" ? s.name.trim().slice(0, 40) : "";
    if (!name) return NextResponse.json({ error: "Every column needs a name" }, { status: 400 });
    let id = typeof s?.id === "string" && /^[a-z0-9_-]{1,40}$/.test(s.id) ? s.id : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "col";
    while (used.has(id)) id += "-2";
    used.add(id);
    clean.push({ id, name, done: !!s?.done });
  }
  if (!clean.some((s) => s.done)) return NextResponse.json({ error: "Mark at least one column as “done”" }, { status: 400 });
  if (clean[0].done) return NextResponse.json({ error: "The first column is where new tasks start, so it can't be a done column" }, { status: 400 });
  setStages(clean);
  audit(auth.user.id, "projects.stages", clean.map((s) => s.name).join(" → "));
  return NextResponse.json({ stages: getStages(), services: getServices() });
}
