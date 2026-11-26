"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";

/** Everyone lands on the Core dashboard; with no apps yet it explains what to do. */
export default function Home() {
  const router = useRouter();
  const { loaded } = usePublicConfig();
  const { user, loading } = useCurrentUser();
  useEffect(() => {
    if (loading || !loaded) return;
    router.replace("/apps");
  }, [loading, loaded, router]);
  return null;
}
