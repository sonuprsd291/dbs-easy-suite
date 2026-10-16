"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AuthShell, FormField, SubmitButton } from "@/components/auth/auth-shell";
import { clearCurrentUser } from "@/components/auth/use-current-user";

function safeNext(): string {
  const n = new URLSearchParams(window.location.search).get("next") || "/pipeline";
  return n.startsWith("/") && !n.startsWith("//") ? n : "/pipeline";
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Fresh install with no users → first-run setup
  useEffect(() => {
    fetch("/api/auth/setup")
      .then((r) => r.json())
      .then((d) => { if (d.needsSetup) window.location.replace("/setup"); })
      .catch(() => {});
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(needsCode ? { code } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.needsCode) {
        setNeedsCode(true);
        setError(data.error || null);
        return;
      }
      if (!res.ok) {
        setError(data.error || "Sign in failed");
        return;
      }
      clearCurrentUser();
      window.location.href = safeNext();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Sign in" subtitle="Use the email and password your admin gave you.">
      <form onSubmit={submit} className="space-y-4">
        <FormField label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" autoFocus />
        <FormField label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        {needsCode && <FormField label="6-digit code from your authenticator app" value={code} onChange={setCode} autoComplete="one-time-code" autoFocus />}
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <SubmitButton busy={busy}>Sign in</SubmitButton>
      </form>
    </AuthShell>
  );
}
