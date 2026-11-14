import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import db from "@/lib/db";
import { enabledApps } from "@/lib/apps";
import { parseEnabled } from "@/lib/modules";

/** One app enabled: go straight in. Several: show the launcher. */
export default function Home() {
  return <Suspense><Go /></Suspense>;
}

async function Go(): Promise<null> {
  await connection();
  const apps = enabledApps(parseEnabled(db.settings.get("modules.enabled")));
  redirect(apps.length > 1 ? "/apps" : apps[0]?.home ?? "/crm/pipeline");
  return null;
}
