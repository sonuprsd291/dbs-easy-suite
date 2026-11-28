import { enabledModules } from "@/lib/licence";
import { NextRequest, NextResponse, connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import db from "@/lib/db";
import { getWAConfig } from "@/lib/config";
import { isMailConfigured } from "@/lib/mailer";
import { RULE_ACTIONS, RULE_TRIGGERS, cleanRule, rules, type RuleApp } from "@/lib/suite-automations";

const appParam = (v: string | null): RuleApp | null => (v === "invoice" || v === "core" ? v : null);
/** Invoicing rules need the Invoicing app switched on. Core rules are always available. */
const appOn = (app: RuleApp) => app === "core" || enabledModules().includes("invoice");

/** ?app=invoice|core — the rules, plus what triggers/actions and stages the editor can offer. */
export async function GET(req: NextRequest) {
  await connection();
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const app = appParam(req.nextUrl.searchParams.get("app"));
  if (!app || !appOn(app)) return NextResponse.json({ error: "Unknown app" }, { status: 404 });
  return NextResponse.json({
    rules: rules.list(app), triggers: RULE_TRIGGERS[app].filter((t) => !t.module || enabledModules().includes(t.module as never)),
    actions: RULE_ACTIONS[app].filter((t) => !t.module || enabledModules().includes(t.module as never)),
    stages: db.stage.findMany().map((s) => ({ id: s.id, name: s.name })),
    team: db.user.findAll().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name })),
    channels: { email: isMailConfigured(), whatsapp: !!(getWAConfig().phoneNumberId && getWAConfig().accessToken) },
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if ("error" in auth) return auth.error;
  const app = appParam(req.nextUrl.searchParams.get("app"));
  if (!app || !appOn(app)) return NextResponse.json({ error: "Unknown app" }, { status: 404 });
  const v = cleanRule(app, await req.json().catch(() => ({})));
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const r = rules.create(app, v);
  audit(auth.user.id, "rule.create", `${app}: ${r.name}`);
  return NextResponse.json(r, { status: 201 });
}
