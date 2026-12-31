"use client";

/** Email campaigns: write once, send to lists, then see who opened, clicked and unsubscribed. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, Copy, Eye, Loader2, MailQuestion, Pause, Play, Plus, Send, Trash2 } from "lucide-react";
import { ChipRow, PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { EmailFrame } from "./editor";
import { EmailBody } from "./blocks";
import { useTemplates } from "./templates";
import { BLANK, READY } from "@/lib/email-ready";
import { abSize, clearWinner } from "@/lib/email-ab";
import { api, CAMPAIGN_STATUS, Empty, Field, fullTime, ghost, input, Metric, Notice, Page, pct, pill, primary, ResultCards, rupees, Title, Toggle, useEmailMeta, type Results, type Stats } from "./shared";

type Row = { id: string; name: string; subject: string; status: string; scheduledAt: string | null; startedAt: string | null; finishedAt: string | null; createdAt: string; from: string | null; lists: string[]; segments: string[]; resendName: string | null; note: string | null; stats: Stats; results: Results };
type Ab = { subjectB: string; percent: number; hours: number; metric: "opened" | "clicked" };
type Campaign = { id: string; name: string; mailboxId: string | null; subject: string; body: string; listIds: string[]; segmentIds: string[]; ab: Ab | null; abWinner: "a" | "b" | null; abDecideAt: string | null; resendOf: string | null; note: string | null; status: string; scheduledAt: string | null; startedAt: string | null; finishedAt: string | null };
type Recipient = { id: string; email: string; name: string | null; status: string; error: string | null; sentAt: string | null; openedAt: string | null; clickedAt: string | null; repliedAt: string | null; unsubscribedAt: string | null };
type ListRow = { id: string; name: string; members: number };
type SegmentRow = { id: string; name: string; people: number };
const ppl = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "person" : "people"}`;

export function EmailCampaigns() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = useCallback(() => { void api<{ campaigns: Row[] }>("/api/email/campaigns").then((r) => r.ok && setRows(r.data.campaigns)); }, []);
  useEffect(load, [load]);
  useEffect(() => { const t = setInterval(load, 20_000); return () => clearInterval(t); }, [load]);
  async function create() {
    const r = await api<{ campaign: Campaign }>("/api/email/campaigns", { method: "POST", body: JSON.stringify({ name: `Campaign ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`, body: BLANK }) });
    if (r.ok) router.push(`/email/campaigns/${r.data.campaign.id}`);
  }
  usePhoneAction({ label: "New campaign", icon: Plus, onClick: () => void create() });
  return (
    <Page wide>
      <Title title="Campaigns" eyebrow="Email marketing" actions={<button type="button" onClick={create} className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> New campaign</button>} />
      {!rows ? <div className="phone-card h-40 animate-pulse" /> : !rows.length ? (
        <Empty icon={Send} title="No campaigns yet" text="Send an offer, a newsletter or an announcement to a list, from your own business email."><button type="button" onClick={create} className={primary}><Plus className="w-4 h-4" /> New campaign</button></Empty>
      ) : (
        <ul className="space-y-2">
          {rows.map((c) => {
            const s = CAMPAIGN_STATUS[c.status] ?? CAMPAIGN_STATUS.draft;
            const sent = c.stats.sent;
            return (
              <li key={c.id}><Link href={`/email/campaigns/${c.id}`} className="phone-card flex flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:bg-muted/60">
                <span className="min-w-0 flex-1 basis-60">
                  <span className="flex items-center gap-2"><span className="truncate font-semibold">{c.name}</span><span className={`${pill} ${s.cls}`}>{s.label}</span></span>
                  <span className="block truncate text-sm text-muted-foreground">{c.subject || "No subject yet"}</span>
                  <span className="block text-xs text-muted-foreground">{c.status === "scheduled" && c.scheduledAt ? `Goes ${fullTime(c.scheduledAt)}` : c.finishedAt ? `Sent ${fullTime(c.finishedAt)}` : c.startedAt ? `Started ${fullTime(c.startedAt)}` : (c.resendName ? `People who didn't open ${c.resendName}` : [...c.lists, ...c.segments].join(", ")) || "No one picked yet"}</span>
                </span>
                {c.status !== "draft" && c.status !== "scheduled" && (
                  <span className="flex gap-5 text-center text-sm tabular-nums">
                    <span><span className="block font-bold">{sent.toLocaleString("en-IN")}</span><span className="text-xs text-muted-foreground">sent</span></span>
                    <span><span className="block font-bold">{pct(c.stats.opened, sent)}</span><span className="text-xs text-muted-foreground">opened</span></span>
                    <span><span className="block font-bold">{pct(c.stats.clicked, sent)}</span><span className="text-xs text-muted-foreground">clicked</span></span>
                    {c.results.revenue != null ? <span><span className="block font-bold">{rupees(c.results.revenue)}</span><span className="text-xs text-muted-foreground">payments</span></span>
                      : c.results.leads != null && <span><span className="block font-bold">{c.results.leads}</span><span className="text-xs text-muted-foreground">leads</span></span>}
                  </span>
                )}
              </Link></li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}

export function EmailCampaign({ id }: { id: string }) {
  const router = useRouter();
  const { meta } = useEmailMeta();
  const { templates } = useTemplates();
  const [c, setC] = useState<Campaign | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [lists, setLists] = useState<ListRow[]>([]);
  const [segs, setSegs] = useState<SegmentRow[]>([]);
  const [results, setResults] = useState<Results | null>(null);
  const [reach, setReach] = useState<{ count: number; blocked: number; limited: number } | null>(null);
  const [variants, setVariants] = useState<{ a: Stats; b: Stats } | null>(null);
  const [resendName, setResendName] = useState<string | null>(null);
  const [show, setShow] = useState("all");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sheet, setSheet] = useState<"" | "test" | "schedule" | "send" | "preview">("");
  const [testTo, setTestTo] = useState("");
  const [at, setAt] = useState("");
  const load = useCallback(() => {
    void api<{ campaign: Campaign; stats: Stats; results: Results; recipients: Recipient[]; variants: { a: Stats; b: Stats } | null; resendName: string | null }>(`/api/email/campaigns/${id}?show=${show}`).then((r) => {
      if (!r.ok) return;
      setStats(r.data.stats); setResults(r.data.results); setRecipients(r.data.recipients); setVariants(r.data.variants); setResendName(r.data.resendName);
      setC((cur) => (cur && dirty ? { ...cur, status: r.data.campaign.status } : r.data.campaign));
    });
  }, [id, show, dirty]);
  useEffect(load, [load]);
  useEffect(() => { void api<{ lists: ListRow[] }>("/api/email/lists").then((r) => r.ok && setLists(r.data.lists)); void api<{ segments: SegmentRow[] }>("/api/email/segments").then((r) => r.ok && setSegs(r.data.segments)); }, []);
  const picked = c && (c.status === "draft" || c.status === "scheduled") ? JSON.stringify({ listIds: c.listIds, segmentIds: c.segmentIds, resendOf: c.resendOf }) : "";
  useEffect(() => {
    if (!picked) return;
    let stale = false;
    void api<{ count: number; blocked: number; limited: number }>("/api/email/audience", { method: "POST", body: picked }).then((r) => { if (r.ok && !stale) setReach(r.data); });
    return () => { stale = true; };
  }, [picked]);
  const live = c && (c.status === "sending" || c.status === "paused" || c.status === "sent");
  useEffect(() => { if (!live) return; const t = setInterval(load, 10_000); return () => clearInterval(t); }, [live, load]);

  const set = (p: Partial<Campaign>) => { setC((x) => (x ? { ...x, ...p } : x)); setDirty(true); };
  async function save(quiet = false) {
    if (!c) return false;
    setBusy("save");
    const r = await api<{ campaign: Campaign }>(`/api/email/campaigns/${id}`, { method: "PATCH", body: JSON.stringify({ name: c.name, subject: c.subject, body: c.body, mailboxId: c.mailboxId, listIds: c.listIds, segmentIds: c.segmentIds, ab: c.ab, ...(c.resendOf ? {} : { resendOf: null }) }) });
    setBusy("");
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return false; }
    setDirty(false);
    if (!quiet) setMsg({ ok: true, text: "Saved" });
    return true;
  }
  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (dirty && !(await save(true))) return;
    setBusy(action);
    const r = await api<{ queued?: number; campaign?: Campaign }>(`/api/email/campaigns/${id}/send`, { method: "POST", body: JSON.stringify({ action, ...extra }) });
    setBusy("");
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" }); return; }
    if (action === "resend" && r.data.campaign) { router.push(`/email/campaigns/${r.data.campaign.id}`); return; }
    setSheet("");
    setMsg({ ok: true, text: action === "winner" ? "Sending that subject to the rest" : action === "test" ? "Test sent" : action === "send" ? `Sending to ${r.data.queued ?? 0} people` : action === "schedule" ? "Scheduled" : action === "pause" ? "Paused" : "Sending again" });
    load();
  }
  async function copy() {
    const r = await api<{ campaign: Campaign }>(`/api/email/campaigns/${id}`, { method: "POST" });
    if (r.ok) router.push(`/email/campaigns/${r.data.campaign.id}`);
  }
  async function remove() {
    if (!window.confirm("Delete this campaign and its results?")) return;
    const r = await api(`/api/email/campaigns/${id}`, { method: "DELETE" });
    if (r.ok) router.push("/email/campaigns"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }

  if (!c) return <Page><div className="phone-card h-64 animate-pulse" /></Page>;
  const s = CAMPAIGN_STATUS[c.status] ?? CAMPAIGN_STATUS.draft;
  const people = reach?.count ?? 0;
  const editable = c.status === "draft" || c.status === "scheduled";

  if (!editable && stats) {
    const sent = stats.sent;
    return (
      <Page wide>
        <Title title={c.name} eyebrow={<span className="inline-flex items-center gap-2">Campaign <span className={`${pill} ${s.cls}`}>{s.label}</span></span>} back={{ href: "/email/campaigns", label: "Campaigns" }}
          actions={<>
            {c.status === "sending" && <button type="button" onClick={() => act("pause")} className={ghost}><Pause className="w-4 h-4" /> Pause</button>}
            {c.status === "paused" && <button type="button" onClick={() => act("resume")} className={primary}><Play className="w-4 h-4" /> Resume</button>}
            {c.status === "sent" && <button type="button" onClick={() => act("resend")} disabled={!!busy} className={ghost} title="A new draft for the people who didn't open this one"><MailQuestion className="w-4 h-4" /> Send again to non-openers</button>}
            <button type="button" onClick={copy} className={ghost} title="Copy into a new draft"><Copy className="w-4 h-4" /><span className="max-sm:hidden">Copy</span></button>
          </>} />
        <p className="text-sm text-muted-foreground">{c.subject}{c.startedAt ? ` · started ${fullTime(c.startedAt)}` : ""}{c.finishedAt ? ` · finished ${fullTime(c.finishedAt)}` : ""}</p>
        {c.status === "sending" && stats.queued > 0 && <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800 dark:bg-sky-500/10 dark:text-sky-300">Sending a few a minute so your mailbox stays in good standing: {stats.queued.toLocaleString("en-IN")} still to go.</p>}
        {c.note && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{c.note}</p>}
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
          <Metric label="Sent" value={sent.toLocaleString("en-IN")} sub={`of ${stats.total.toLocaleString("en-IN")}`} />
          <Metric label="Opened" value={pct(stats.opened, sent)} sub={ppl(stats.opened)} />
          <Metric label="Clicked" value={pct(stats.clicked, sent)} sub={ppl(stats.clicked)} />
          <Metric label="Replied" value={pct(stats.replied, sent)} sub={ppl(stats.replied)} />
          <Metric label="Unsubscribed" value={stats.unsubscribed} sub={stats.failed + stats.skipped ? `${stats.failed + stats.skipped} not sent` : undefined} />
          <Metric label="Bounced" value={pct(stats.bounced, sent)} sub={ppl(stats.bounced)} />
        </div>
        {c.ab && variants && <AbResult c={c} ab={c.ab} v={variants} held={stats.held} busy={!!busy} onPick={(winner) => act("winner", { winner })} />}
        {results && <ResultCards results={results} />}
        <p className="text-xs text-muted-foreground">Opens are approximate: some email apps hide them, others open every email by themselves.</p>
        <ChipRow label="Show" value={show} onChange={setShow} items={[{ id: "all", label: "Everyone" }, { id: "opened", label: "Opened" }, { id: "clicked", label: "Clicked" }, { id: "replied", label: "Replied" }, { id: "unsubscribed", label: "Unsubscribed" }, { id: "failed", label: "Not delivered" }]} />
        <ul className="phone-card divide-y">
          {!recipients.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No one here.</li>}
          {recipients.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.name || r.email}</span>{r.name && <span className="block truncate text-xs text-muted-foreground">{r.email}</span>}</span>
              <span className="text-xs text-muted-foreground">
                {r.status === "queued" ? "Waiting" : r.status === "held" ? "Waiting for the subject test" : r.status === "failed" ? <span className="text-red-600" title={r.error ?? ""}>Not sent{r.error ? `: ${r.error.slice(0, 60)}` : ""}</span> : r.status === "bounced" ? <span className="text-red-600" title={r.error ?? ""}>Bounced</span> : r.status === "skipped" ? `Skipped (${(r.error ?? "Unsubscribed or bounced earlier").replace(/^./, (x) => x.toLowerCase())})` : r.unsubscribedAt ? "Unsubscribed" : r.repliedAt ? "Replied" : r.clickedAt ? "Clicked" : r.openedAt ? "Opened" : "Sent"}
              </span>
            </li>
          ))}
        </ul>
        <details className="phone-card p-4"><summary className="cursor-pointer text-sm font-semibold">The email</summary><div className="mt-3"><EmailFrame html={c.body} /></div></details>
        {c.status !== "sending" && <button type="button" onClick={remove} className="flex items-center gap-1.5 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete campaign</button>}
        <Notice msg={msg} onClose={() => setMsg(null)} />
      </Page>
    );
  }

  return (
    <Page wide>
      <Title title={c.name || "Campaign"} eyebrow={<span className="inline-flex items-center gap-2">Campaign <span className={`${pill} ${s.cls}`}>{c.status === "scheduled" && c.scheduledAt ? `Goes ${fullTime(c.scheduledAt)}` : s.label}</span></span>} back={{ href: "/email/campaigns", label: "Campaigns" }}
        actions={<button type="button" onClick={() => save()} disabled={!dirty || busy === "save"} className={ghost}>{busy === "save" ? <Loader2 className="w-4 h-4 animate-spin" /> : null}{dirty ? "Save" : "Saved"}</button>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4 min-w-0">
          <Field label="Subject"><input value={c.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="{{first_name|Hi}}, our festive offer is here" className={input} /></Field>
          <AbForm c={c} people={people - (reach?.limited ?? 0)} onChange={(ab) => set({ ab })} />
          <Field label="Start from a template">
            <select value="" onChange={(e) => { const t = [...READY, ...(templates ?? [])].find((x) => x.id === e.target.value); if (t && (!dirty || window.confirm("Replace what you've written with this template?"))) set({ body: t.body, subject: c.subject || t.subject }); }} className={input}>
              <option value="">Pick a template…</option>{!!templates?.length && <optgroup label="Yours">{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}<optgroup label="Ready-made">{READY.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
            </select>
          </Field>
          <EmailBody value={c.body} onChange={(body) => set({ body })} minHeight={360} />
          <p className="text-xs text-muted-foreground">An Unsubscribe link and your footer (Email settings) are added at the bottom of every email.</p>
        </div>
        <aside className="space-y-4">
          <Field label="Campaign name (only you see it)"><input value={c.name} onChange={(e) => set({ name: e.target.value })} className={input} /></Field>
          <Field label="Send from">
            <select value={c.mailboxId ?? ""} onChange={(e) => set({ mailboxId: e.target.value || null })} className={input}>
              {!meta?.mailboxes.length && <option value="">Connect a mailbox first</option>}
              {meta?.mailboxes.map((m) => <option key={m.id} value={m.id}>{m.fromName ? `${m.fromName} <${m.address}>` : m.address}</option>)}
            </select>
          </Field>
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-muted-foreground">Send to</p>
            {c.resendOf ? (
              <div className="phone-card space-y-1 px-3 py-2.5 text-sm"><p>People who got <b>{resendName ?? "the first campaign"}</b> and didn&apos;t open it. Try a different subject this time.</p><button type="button" onClick={() => set({ resendOf: null })} className="font-semibold text-indigo-600">Pick lists instead</button></div>
            ) : !lists.length && !segs.length ? <p className="text-sm text-muted-foreground"><Link href="/email/segments" className="font-semibold text-indigo-600">Make a segment</Link> or <Link href="/email/lists" className="font-semibold text-indigo-600">a list</Link> first.</p> : (
              <ul className="phone-card divide-y">
                {segs.map((l) => (
                  <li key={l.id}><label className="flex items-center gap-2.5 px-3 py-2.5 text-sm">
                    <input type="checkbox" checked={c.segmentIds.includes(l.id)} onChange={(e) => set({ segmentIds: e.target.checked ? [...c.segmentIds, l.id] : c.segmentIds.filter((x) => x !== l.id) })} />
                    <span className="min-w-0 flex-1">{l.name} <span className="text-xs text-muted-foreground">segment</span></span><span className="tabular-nums text-muted-foreground">{l.people}</span>
                  </label></li>
                ))}
                {lists.map((l) => (
                  <li key={l.id}><label className="flex items-center gap-2.5 px-3 py-2.5 text-sm">
                    <input type="checkbox" checked={c.listIds.includes(l.id)} onChange={(e) => set({ listIds: e.target.checked ? [...c.listIds, l.id] : c.listIds.filter((x) => x !== l.id) })} />
                    <span className="flex-1">{l.name}</span><span className="tabular-nums text-muted-foreground">{l.members}</span>
                  </label></li>
                ))}
              </ul>
            )}
            {reach && (people > 0 || reach.blocked > 0) && <p className="mt-1.5 text-xs text-muted-foreground">{people.toLocaleString("en-IN")} people will get it, each once{reach.blocked ? `; ${reach.blocked.toLocaleString("en-IN")} unsubscribed or bounced are left out` : ""}.{reach.limited ? ` ${reach.limited.toLocaleString("en-IN")} of them already got their campaign emails for this week and would be left out today.` : ""}{c.segmentIds.length && !c.resendOf ? " Segments are counted again when it goes." : ""}</p>}
          </div>
          <div className="space-y-2">
            <button type="button" onClick={() => setSheet("send")} className={`${primary} w-full`}><Send className="w-4 h-4" /> Send now</button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setSheet("schedule")} className={ghost}><Calendar className="w-4 h-4" /> Schedule</button>
              <button type="button" onClick={() => setSheet("test")} className={ghost}>Send test</button>
            </div>
            <button type="button" onClick={() => setSheet("preview")} className={`${ghost} w-full`}><Eye className="w-4 h-4" /> Preview</button>
            {c.status === "scheduled" && <button type="button" onClick={() => act("pause")} className="w-full py-2 text-sm font-semibold text-amber-700">Cancel the schedule</button>}
            <button type="button" onClick={remove} className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete draft</button>
          </div>
        </aside>
      </div>
      {sheet === "test" && (
        <PhoneSheet title="Send a test" onClose={() => setSheet("")}>
          <div className="space-y-3">
            <Field label="Send it to" hint="Your own address. Merge fields use your name."><input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@yourbusiness.com" className={input} autoFocus /></Field>
            <button type="button" onClick={() => act("test", { to: testTo })} disabled={!testTo || busy === "test"} className={`${primary} w-full`}>{busy === "test" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send test</button>
          </div>
        </PhoneSheet>
      )}
      {sheet === "schedule" && (
        <PhoneSheet title="Schedule" onClose={() => setSheet("")}>
          <div className="space-y-3">
            <Field label="Send on"><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={input} /></Field>
            <button type="button" onClick={() => act("schedule", { at: at ? new Date(at).toISOString() : "" })} disabled={!at || !!busy} className={`${primary} w-full`}>Schedule</button>
          </div>
        </PhoneSheet>
      )}
      {sheet === "send" && (
        <PhoneSheet title="Send this campaign?" onClose={() => setSheet("")}>
          <div className="space-y-3">
            <p className="text-sm">It goes to <b>{people.toLocaleString("en-IN")}</b> people from <b>{meta?.mailboxes.find((m) => m.id === c.mailboxId)?.address ?? "no mailbox"}</b>, a few a minute. You can pause it any time.</p>
            <button type="button" onClick={() => act("send")} disabled={!!busy} className={`${primary} w-full`}>{busy === "send" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send to {people.toLocaleString("en-IN")} people</button>
          </div>
        </PhoneSheet>
      )}
      {sheet === "preview" && (
        <PhoneSheet title={c.subject || "Preview"} onClose={() => setSheet("")}>
          <EmailFrame html={c.body.replace(/\{\{\s*first_name\s*(\|[^}]*)?\}\}/gi, meta?.me.name.split(" ")[0] ?? "there").replace(/\{\{\s*name\s*(\|[^}]*)?\}\}/gi, meta?.me.name ?? "")} minHeight={300} />
        </PhoneSheet>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

/** Two subjects against each other */
function AbForm({ c, people, onChange }: { c: Campaign; people: number; onChange: (ab: Ab | null) => void }) {
  const ab = c.ab;
  if (!ab) return <button type="button" onClick={() => onChange({ subjectB: "", percent: 20, hours: 4, metric: "opened" })} className="text-sm font-semibold text-indigo-600">Test a second subject (A/B test)</button>;
  const side = abSize(people, ab.percent), whole = people > 0 && side * 2 >= people;
  return (
    <div className="phone-card space-y-3 p-3">
      <Toggle on onChange={() => onChange(null)} label="A/B test the subject" hint="Some people get each subject, then the rest get the better one" />
      <Field label="Second subject (B)"><input value={ab.subjectB} onChange={(e) => onChange({ ...ab, subjectB: e.target.value })} className={input} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Test on"><select value={ab.percent} onChange={(e) => onChange({ ...ab, percent: Number(e.target.value) })} className={input}>{[10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n === 100 ? "Everyone, half each" : `${n}% of people`}</option>)}</select></Field>
        <Field label="Better means more"><select value={ab.metric} onChange={(e) => onChange({ ...ab, metric: e.target.value as Ab["metric"] })} className={input}><option value="opened">Opens</option><option value="clicked">Clicks</option></select></Field>
        <Field label="Then wait"><select value={ab.hours} disabled={whole} onChange={(e) => onChange({ ...ab, hours: Number(e.target.value) })} className={input}>{[1, 2, 4, 8, 24, 48].map((n) => <option key={n} value={n}>{n} hour{n === 1 ? "" : "s"}</option>)}</select></Field>
      </div>
      {people > 0 && <p className="text-xs text-muted-foreground">{whole ? `All ${ppl(people)} are in the test, half on each subject.${ab.percent < 100 ? " There are too few to keep some back for the winner." : ""}` : `${ppl(side)} get each subject. The other ${(people - side * 2).toLocaleString("en-IN")} get the better one ${ab.hours} hour${ab.hours === 1 ? "" : "s"} after the test has gone out.`}</p>}
    </div>
  );
}

function AbResult({ c, ab, v, held, busy, onPick }: { c: Campaign; ab: Ab; v: { a: Stats; b: Stats }; held: number; busy: boolean; onPick: (w: "a" | "b") => void }) {
  const m = ab.metric, lead = v.b.sent && v.a.sent && v.b[m] / v.b.sent > v.a[m] / v.a.sent ? "b" : "a";
  const sure = clearWinner(v.a[m], v.a.sent, v.b[m], v.b.sent), testing = v.a.queued + v.b.queued > 0;
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">Subject test</h2>
      <ul className="phone-card divide-y">
        {(["a", "b"] as const).map((k) => (
          <li key={k} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <span className="min-w-0 flex-1 basis-52"><span className="block text-xs font-semibold text-muted-foreground">Subject {k.toUpperCase()}{c.abWinner === k ? " · sent to the rest" : ""}</span><span className="block font-medium">{k === "a" ? c.subject : ab.subjectB}</span></span>
            <span className="flex gap-5 text-center text-sm tabular-nums">
              {([["sent", v[k].sent.toLocaleString("en-IN")], ["opened", pct(v[k].opened, v[k].sent)], ["clicked", pct(v[k].clicked, v[k].sent)]] as const).map(([l, n]) => <span key={l}><span className={`block ${l === m ? "font-extrabold" : "font-medium"}`}>{n}</span><span className="text-xs text-muted-foreground">{l}</span></span>)}
            </span>
            {held > 0 && !testing && <button type="button" disabled={busy} onClick={() => onPick(k)} className={ghost}>Send this to the rest</button>}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {held > 0 ? `${ppl(held)} ${held === 1 ? "is" : "are"} waiting. ${testing || !c.abDecideAt ? `The better subject goes to them ${ab.hours} hour${ab.hours === 1 ? "" : "s"} after the test has gone out.` : `The better subject goes to them after ${fullTime(c.abDecideAt)}, or pick one now.`} ` : ""}
        {!v.a.sent || !v.b.sent ? "" : sure ? `Subject ${lead.toUpperCase()} is clearly ahead on ${m === "opened" ? "opens" : "clicks"}.` : "The two are too close to call: a difference this small can be luck."}
      </p>
    </section>
  );
}
