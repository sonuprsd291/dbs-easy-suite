"use client";

import { useCallback, useEffect, useState } from "react";
import { AtSign, CheckCircle2, Copy, Loader2, MessageCircle, XCircle } from "lucide-react";
import { FacebookIcon as Facebook, InstagramIcon as Instagram } from "@/components/inbox/channel-icons";
import { ConnectButton, useConnectStatus } from "./easy-connect";

type Status = { via?: string; on: boolean; pageId: string; pageName: string; igUsername: string; hasToken: boolean; ownToken: boolean; tokenHint: string; webhook: { url: string; verifyToken: boolean; appSecret: boolean } };
const card = "rounded-xl border bg-card p-5 space-y-4";
const inp = "w-full rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className="flex items-start gap-2">{ok ? <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0 mt-0.5" /> : <XCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />}<span>{children}</span></li>;
}

/** Settings → Instagram & Facebook: connect the Page (and its Instagram account) for DMs and comments */
export function SocialInboxCard() {
  const [s, setS] = useState<Status | null>(null);
  const [cs] = useConnectStatus();
  const easy = !!cs?.kinds.includes("facebook");
  const [pageId, setPageId] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; warn?: string | null } | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/social/connect", { cache: "no-store" }).catch(() => null);
    if (r?.ok) { const d: Status = await r.json(); setS(d); setPageId((p) => p || d.pageId); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function connect() {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/social/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pageId, token }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (r?.ok) { setToken(""); setMsg({ ok: true, text: `Connected to ${d.pageName || "your Page"}${d.igUsername ? ` and @${d.igUsername} on Instagram` : ""}.`, warn: d.warning }); }
    else setMsg({ ok: false, text: d.error || "Could not connect" });
    void load();
  }
  const copy = (t: string) => { navigator.clipboard?.writeText(t).catch(() => {}); };

  if (!s) return <div className={card}><div className="skeleton h-24 rounded-lg" /></div>;
  const connected = !!s.pageName;
  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-pink-500 via-fuchsia-500 to-indigo-500 text-white grid place-items-center shrink-0"><MessageCircle className="w-4 h-4" /></span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold">Instagram &amp; Facebook inbox</h2>
            <p className="text-sm text-muted-foreground">Instagram DMs, Messenger chats and comments on your posts arrive in the CRM&apos;s Social inbox, separate from WhatsApp.</p>
          </div>
        </div>
        {connected && (
          <div className="grid sm:grid-cols-2 gap-2">
            <div className="rounded-lg border px-3 py-2.5 flex items-center gap-2.5"><Facebook className="w-4 h-4 text-blue-600" /><span className="min-w-0"><span className="block text-sm font-medium truncate">{s.pageName}</span><span className="block text-xs text-muted-foreground">Messenger + Page comments</span></span></div>
            <div className="rounded-lg border px-3 py-2.5 flex items-center gap-2.5"><Instagram className="w-4 h-4 text-pink-600" /><span className="min-w-0"><span className="block text-sm font-medium truncate">{s.igUsername ? `@${s.igUsername}` : "Not linked"}</span><span className="block text-xs text-muted-foreground">{s.igUsername ? "Instagram DMs + comments" : "Link an Instagram professional account to this Page"}</span></span></div>
          </div>
        )}
        {easy && <>
          <ConnectButton kind="facebook" label={connected ? "Reconnect with Facebook" : "Continue with Facebook"} />
          <p className="text-xs text-muted-foreground">Sign in with Facebook and tick your Page and its Instagram account. Everything else is set up for you.</p>
        </>}
        <details className="rounded-lg border px-3.5 py-2.5 group" open={!easy || (!!s.ownToken && s.via !== "connect")}>
          <summary className="text-sm font-medium cursor-pointer select-none">Advanced: use your own Meta app and token</summary>
          <div className="space-y-4 pt-3">
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block space-y-1"><span className="text-xs font-medium">Facebook Page ID</span>
            <input className={inp} value={pageId} onChange={(e) => setPageId(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 104523456789012" inputMode="numeric" /></label>
          <label className="block space-y-1"><span className="text-xs font-medium">Page access token {s.ownToken && <span className="text-muted-foreground font-normal">(saved {s.tokenHint})</span>}</span>
            <input className={inp} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={s.hasToken ? "Leave blank to keep the saved token" : "System user or Page token"} autoComplete="new-password" data-1p-ignore data-lpignore="true" data-bwignore /></label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={connect} disabled={busy || !pageId || (!token && !s.hasToken)} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{connected ? "Reconnect" : "Connect"}
          </button>
          {msg && <span role="status" className={`text-sm ${msg.ok ? "text-green-600" : "text-red-600"}`}>{msg.text}</span>}
        </div>
        {msg?.warn && <p role="alert" className="text-sm rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 px-3 py-2.5">{msg.warn}</p>}
          </div>
        </details>
      </div>

      {s.via !== "connect" && <div className={card}>
        <h3 className="text-sm font-semibold flex items-center gap-2"><AtSign className="w-4 h-4 text-muted-foreground" /> Using your own Meta app: set up once</h3>
        <ul className="text-sm space-y-1.5">
          <Check ok={s.webhook.appSecret}>App Secret saved (Settings → Meta → Instant Forms)</Check>
          <Check ok={s.webhook.verifyToken}>Webhook verify token saved (same place)</Check>
          <Check ok={connected}>Page connected above (this also subscribes the Page to messages and comments)</Check>
        </ul>
        <ol className="text-sm text-muted-foreground list-decimal pl-5 space-y-1">
          <li>In your Meta app → Webhooks, use this callback URL for both <b>Page</b> (fields: messages, message_echoes, feed) and <b>Instagram</b> (fields: messages, comments):</li>
        </ol>
        <div className="flex rounded-lg border bg-muted/40 overflow-hidden">
          <code className="flex-1 min-w-0 px-3 py-2 text-xs font-mono break-all select-all">{s.webhook.url}</code>
          <button type="button" onClick={() => copy(s.webhook.url)} aria-label="Copy webhook URL" className="px-3 border-l text-muted-foreground hover:text-foreground hover:bg-muted"><Copy className="w-4 h-4" /></button>
        </div>
        <ol start={2} className="text-sm text-muted-foreground list-decimal pl-5 space-y-1">
          <li>The token needs: pages_messaging, pages_read_engagement, pages_manage_engagement, pages_manage_metadata, instagram_basic, instagram_manage_messages, instagram_manage_comments.</li>
          <li>On Instagram, turn on <b>Allow access to messages</b> (Settings → Messages and story replies → Connected tools).</li>
          <li>Meta lets you reply to a DM for 24 hours after their last message, and send one private reply per comment within 7 days.</li>
        </ol>
      </div>}
    </div>
  );
}
