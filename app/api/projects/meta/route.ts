import { NextRequest, NextResponse, connection } from "next/server";
import db from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { getServices, getStages, listTemplates, seedTemplates, seesAllProjects } from "@/lib/projects-db";
import { canInvoice, requireProjectsUser } from "@/lib/projects-api";

/** What the Projects screens need: columns, the team that can be assigned, templates. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireProjectsUser(req);
  if ("error" in auth) return auth.error;
  seedTemplates();
  const team = db.user.findAll().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, role: u.role, apps: u.apps ? JSON.parse(u.apps) : null }))
    .filter((u) => userHasApp(u, "projects")).map(({ id, name }) => ({ id, name }));
  return NextResponse.json({
    stages: getStages(), services: getServices(), team, templates: listTemplates().map((t) => ({ id: t.id, name: t.name, billingType: t.billingType, taskCount: t.tasks.length })),
    me: { id: auth.user.id, manager: seesAllProjects(auth.user), admin: auth.user.role === "admin" },
    invoicing: canInvoice(auth.user),
  });
}
