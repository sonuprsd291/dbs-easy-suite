import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getStages, setStages, type Stage } from "@/lib/projects-db";
import { projectsOn } from "@/lib/projects-api";

export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ stages: getStages() });
}

/** { stages: [{ id?, name, done }] } — the task columns, in order. */
export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  if (!projectsOn()) return NextResponse.json({ error: "Projects is switched off" }, { status: 404 });
  const { stages } = await req.json().catch(() => ({}));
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
  return NextResponse.json({ stages: getStages() });
}
