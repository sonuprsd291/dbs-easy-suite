"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { appsForUser } from "@/lib/apps";
import { BroadcastsPage } from "./broadcasts-page";

/** Broadcasts live in the WhatsApp app for people who have it (with these ones in its list); everyone else keeps this page. */
export function BroadcastsGate() {
  const router = useRouter();
  const { user, loading } = useCurrentUser();
  const { modules, loaded } = usePublicConfig();
  const ready = !loading && loaded, moved = ready && appsForUser(modules, user).some((a) => a.id === "whatsapp");
  useEffect(() => { if (moved) router.replace("/whatsapp/broadcasts"); }, [moved, router]);
  return ready && !moved ? <BroadcastsPage /> : <div className="app-shell bg-background" aria-busy />;
}
