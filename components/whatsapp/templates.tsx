"use client";

/** The message templates WhatsApp has approved (or is checking), ready to start a broadcast from. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutTemplate } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import type { WaTemplate } from "@/lib/wa-templates";
import { api, Empty, ghost, Notice, Page, pill, primary, Title } from "@/components/marketing/shared";

const LOOK: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: "Approved", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  PENDING: { label: "Being checked", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  REJECTED: { label: "Rejected", cls: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  PAUSED: { label: "Paused by WhatsApp", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  DISABLED: { label: "Turned off by WhatsApp", cls: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
};
const KIND: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utility", AUTHENTICATION: "Login code" };

export function WaTemplatesPage() {
  const router = useRouter();
  const { user } = useCurrentUser();
  const [list, setList] = useState<WaTemplate[] | null>(null);
  const [why, setWhy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { void api<WaTemplate[]>("/api/whatsapp/templates").then((r) => { if (r.ok) setList(r.data); else { setList([]); setWhy(r.data.error ?? "Couldn't load templates"); } }); }, []);
  async function use(t: WaTemplate) {
    const r = await api<{ broadcast: { id: string } }>("/api/wa/broadcasts", { method: "POST", body: JSON.stringify({ template: { name: t.name, language: t.language, params: Array.from({ length: t.vars }, () => "") } }) });
    if (r.ok) router.push(`/whatsapp/broadcasts/${r.data.broadcast.id}`); else setMsg({ ok: false, text: r.data.error ?? "Couldn't start one" });
  }
  const make = user?.role === "admin" ? <Link href="/crm/settings#whatsapp" className={ghost}>Create or edit in Settings</Link> : null;
  return (
    <Page wide>
      <Title title="Templates" eyebrow="WhatsApp marketing" actions={make} />
      <p className="text-sm text-muted-foreground">WhatsApp checks every template before it can be used. Offers should be Marketing templates: WhatsApp can change the kind, or pause one, if customers block or report it.</p>
      {!list ? <div className="phone-card h-40 animate-pulse" /> : why ? <p role="alert" className="phone-card p-4 text-sm">{why}</p> : !list.length ? <Empty icon={LayoutTemplate} title="No templates yet" text="Create one in Settings, then use it here once WhatsApp approves it." /> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {list.map((t) => {
            const s = LOOK[t.status] ?? { label: t.status.toLowerCase().replace(/_/g, " "), cls: "bg-muted text-muted-foreground" };
            return (
              <li key={t.id} className="phone-card flex flex-col gap-2 p-4 text-sm">
                <p className="flex items-center gap-2"><span className="min-w-0 truncate font-semibold">{t.name}</span><span className={`${pill} shrink-0 ${s.cls}`}>{s.label}</span></p>
                <p className="text-xs text-muted-foreground">{KIND[t.category] ?? t.category} · {t.language}{t.headerFormat !== "NONE" && t.headerFormat !== "TEXT" ? ` · with a ${t.headerFormat === "DOCUMENT" ? "PDF" : t.headerFormat.toLowerCase()}` : ""}</p>
                <div className="flex-1 whitespace-pre-wrap break-words rounded-xl bg-muted/60 p-3">{t.headerFormat === "TEXT" && <b className="block">{t.headerText}</b>}{t.body}{t.footer && <span className="mt-1 block text-xs text-muted-foreground">{t.footer}</span>}</div>
                {t.buttons.length > 0 && <p className="flex flex-wrap gap-1.5">{t.buttons.map((b, i) => <span key={i} className="rounded-full border px-2.5 py-0.5 text-xs font-medium">{b.text}</span>)}</p>}
                {t.status === "APPROVED" && t.category !== "AUTHENTICATION" && <button type="button" onClick={() => use(t)} className={`${primary} self-start`}>Use in a broadcast</button>}
              </li>
            );
          })}
        </ul>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
