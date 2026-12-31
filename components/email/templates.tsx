"use client";

/** Saved email designs, to start campaigns and automated emails from */
import { useCallback, useEffect, useState } from "react";
import { LayoutTemplate, Plus, Trash2 } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { EmailFrame } from "./editor";
import { EmailBody } from "./blocks";
import { BLANK, READY } from "@/lib/email-ready";
import { api, Empty, Field, input, Notice, Page, primary, Title, when } from "./shared";

export type Template = { id: string; name: string; subject: string; body: string; updatedAt: string };

export function useTemplates() {
  const [rows, setRows] = useState<Template[] | null>(null);
  const load = useCallback(() => { void api<{ templates: Template[] }>("/api/email/templates").then((r) => r.ok && setRows(r.data.templates)); }, []);
  useEffect(load, [load]);
  return { templates: rows, reload: load };
}

export function EmailTemplates() {
  const { templates, reload } = useTemplates();
  const [edit, setEdit] = useState<Partial<Template> | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const blank = () => setEdit({ name: "", subject: "", body: BLANK });
  usePhoneAction({ label: "New template", icon: Plus, onClick: blank });
  async function save() {
    if (!edit) return;
    const r = await api(edit.id ? `/api/email/templates/${edit.id}` : "/api/email/templates", { method: edit.id ? "PATCH" : "POST", body: JSON.stringify(edit) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    setEdit(null); reload(); setMsg({ ok: true, text: "Saved" });
  }
  async function remove(t: Template) {
    if (!window.confirm(`Delete "${t.name}"?`)) return;
    await api(`/api/email/templates/${t.id}`, { method: "DELETE" }); reload();
  }
  return (
    <Page wide>
      <Title title="Templates" eyebrow="Email marketing" actions={<button type="button" onClick={blank} className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> New template</button>} />
      {!templates ? <div className="phone-card h-40 animate-pulse" /> : !templates.length ? (
        <Empty icon={LayoutTemplate} title="No templates yet" text="Save an email you send often (offers, newsletters, reminders) and start campaigns from it."><button type="button" onClick={blank} className={primary}><Plus className="w-4 h-4" /> New template</button></Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => (
            <li key={t.id} className="phone-card flex flex-col overflow-hidden">
              <button type="button" onClick={() => setEdit(t)} className="block h-40 overflow-hidden border-b bg-white text-left"><div className="pointer-events-none origin-top-left scale-[0.6] w-[166%]"><EmailFrame html={t.body} minHeight={260} /></div></button>
              <div className="flex items-center gap-2 p-3">
                <button type="button" onClick={() => setEdit(t)} className="min-w-0 flex-1 text-left"><span className="block truncate font-semibold">{t.name}</span><span className="block truncate text-xs text-muted-foreground">{t.subject || "No subject"} · {when(t.updatedAt)}</span></button>
                <button type="button" onClick={() => remove(t)} aria-label={`Delete ${t.name}`} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">Ready-made</h2>
        <p className="text-sm text-muted-foreground">Pick one, fill in the parts in [[double brackets]] and save it as yours. They&apos;re also in every campaign&apos;s template list.</p>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {READY.map((t) => (
            <li key={t.id}><button type="button" onClick={() => setEdit({ name: t.name, subject: t.subject, body: t.body })} className="phone-card flex w-full flex-col overflow-hidden text-left">
              <span className="block h-40 w-full overflow-hidden border-b bg-white"><span className="pointer-events-none block w-[166%] origin-top-left scale-[0.6]"><EmailFrame html={t.body} minHeight={260} /></span></span>
              <span className="block p-3"><span className="block font-semibold">{t.name}</span><span className="block text-xs text-muted-foreground">{t.about}</span></span>
            </button></li>
          ))}
        </ul>
      </section>
      {edit && (
        <PhoneSheet title={edit.id ? "Edit template" : "New template"} onClose={() => setEdit(null)}>
          <div className="space-y-3">
            <Field label="Name"><input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Monthly newsletter" className={input} /></Field>
            <Field label="Subject"><input value={edit.subject ?? ""} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} placeholder="{{first_name|Hi}}, this month's offers" className={input} /></Field>
            <EmailBody value={edit.body ?? ""} onChange={(body) => setEdit((x) => (x ? { ...x, body } : x))} />
            <button type="button" onClick={save} disabled={!edit.name?.trim()} className={`${primary} w-full`}>Save template</button>
          </div>
        </PhoneSheet>
      )}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
