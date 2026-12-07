"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AuthShell, FormField, SubmitButton } from "@/components/auth/auth-shell";
import { clearCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";

const GOOGLE_ERRORS: Record<string, string> = {
  nouser: "No one in this workspace uses that Google account. Pick the account with your work email, or sign in with your password.",
  inactive: "This account has been deactivated. Contact your admin.",
  cancelled: "Google sign-in was cancelled.",
  expired: "Google sign-in took too long. Try again.",
  google: "Google couldn't confirm your account. Try again.",
  busy: "Too many attempts. Try again in 15 minutes.",
  off: "Google sign-in isn't set up for this workspace.",
  reset2fa: "Two-step sign-in needs an administrator reset",
};

function safeNext(): string {
  const n = new URLSearchParams(window.location.search).get("next") || "/";
  return n.startsWith("/") && !n.startsWith("//") ? n : "/";
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { googleLogin, demo } = usePublicConfig();
  // Back from Google: an error to show, or the authenticator-code step
  const [googleStep, setGoogleStep] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const e = q.get("gerr");
    if (e) setError(GOOGLE_ERRORS[e] ?? GOOGLE_ERRORS.google);
    if (q.get("twostep") === "google") setGoogleStep(true);
  }, []);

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
      if (googleStep) {
        const r = await fetch("/api/auth/google/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { setError(d.error || "Sign in failed"); return; }
        clearCurrentUser();
        window.location.href = typeof d.next === "string" && d.next.startsWith("/") && !d.next.startsWith("//") ? d.next : "/";
        return;
      }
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

  if (googleStep) return (
    <AuthShell title="Two-step sign-in" subtitle="Google confirmed it's you. Now enter the code from your authenticator app.">
      <form onSubmit={submit} className="space-y-4">
        <FormField label="6-digit code" value={code} onChange={setCode} autoComplete="one-time-code" autoFocus />
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <SubmitButton busy={busy}>Sign in</SubmitButton>
        <a href="/login" className="block text-center text-sm text-muted-foreground hover:underline">Back</a>
      </form>
    </AuthShell>
  );

  return (
    <AuthShell title="Sign in" subtitle={googleLogin ? "Use your work Google account, or the email and password your admin gave you." : "Use the email and password your admin gave you."}>
      {googleLogin && (
        <>
          <a href={`/api/auth/google?next=${encodeURIComponent(typeof window === "undefined" ? "/" : safeNext())}`}
            className="flex w-full items-center justify-center gap-2.5 h-10 rounded-lg border bg-background text-sm font-medium hover:bg-muted">
            <svg aria-hidden="true" viewBox="0 0 48 48" className="w-[18px] h-[18px]"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
            Continue with Google
          </a>
          <div className="flex items-center gap-3 text-xs text-muted-foreground my-4"><span className="h-px flex-1 bg-border" />or use your password<span className="h-px flex-1 bg-border" /></div>
        </>
      )}
      {demo && (
        <div className="mb-4 rounded-lg border border-dashed bg-muted/40 p-3 text-sm">
          <p className="font-medium">Live demo</p>
          <p className="text-muted-foreground mt-0.5">Sample data, reset every night. Email <span className="font-mono">{demo.email}</span>, password <span className="font-mono">{demo.password}</span></p>
          <button type="button" onClick={() => { setEmail(demo.email); setPassword(demo.password); }}
            className="mt-2 h-8 rounded-md border bg-background px-3 text-xs font-medium hover:bg-muted">Fill in the demo login</button>
        </div>
      )}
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
