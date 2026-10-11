"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AuthShell, FormField, SubmitButton } from "@/components/auth/auth-shell";

export default function SetupPage() {
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/auth/setup")
      .then((r) => r.json())
      .then((d) => (d.needsSetup ? setReady(true) : window.location.replace("/login")))
      .catch(() => setReady(true));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("Passwords don't match");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Setup failed");
        return;
      }
      window.location.href = "/settings";
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return null;

  return (
    <AuthShell title="Create the admin account" subtitle="This is a new installation. The first account you create becomes the admin.">
      <form onSubmit={submit} className="space-y-4">
        <FormField label="Your name" value={name} onChange={setName} autoComplete="name" autoFocus />
        <FormField label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" />
        <FormField label="Password" type="password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 8 characters" />
        <FormField label="Confirm password" type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <SubmitButton busy={busy}>Create admin account</SubmitButton>
      </form>
    </AuthShell>
  );
}
