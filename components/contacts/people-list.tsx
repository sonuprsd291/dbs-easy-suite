"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePhoneAction } from "@/components/mobile/phone-action";

import { Phone, Plus, Search } from "lucide-react";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useShortcutActions } from "@/components/shortcuts/shortcuts";
import { Avatar, ContactsShell, LabelChip, NewButton, card, inp, parseLabels, type PersonRow, type Team } from "./shared";
import { SelectField } from "@/components/ui/select-field";

/** Contacts → People: everyone you deal with, searchable and filterable by label and owner */
export function PeopleList() {
  usePhoneAction({ label: "New person", icon: Plus, href: "/contacts/new" });
  const router = useRouter();
  const { user } = useCurrentUser();
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [all, setAll] = useState(0);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [team, setTeam] = useState<Team>([]);
  const [label, setLabel] = useState("");
  const [owner, setOwner] = useState("");
  const [q, setQ] = useState("");
  const seq = useRef(0);
  useEffect(() => { if (new URLSearchParams(location.search).get("new") === "1") router.replace("/contacts/new"); }, [router]);
  useShortcutActions({ new: () => router.push("/contacts/new") });

  const load = useCallback(async () => {
    const n = ++seq.current;
    const r = await fetch(`/api/contacts?limit=500${label ? `&label=${encodeURIComponent(label)}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`, { cache: "no-store" });
    if (!r.ok || n !== seq.current) return;
    const d = await r.json();
    setRows(d.contacts); setCounts(d.counts); setAll(d.all); setDefaults(d.defaultLabels ?? []); setTeam(d.team ?? []);
  }, [label, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const chips = [...new Set([...defaults, ...Object.keys(counts)])];
  const shown = (rows ?? []).filter((r) => !owner || (owner === "none" ? !r.ownerId : r.ownerId === owner));
  const who = (id: string | null | undefined) => team.find((t) => t.id === id)?.name ?? "";

  return (
    <ContactsShell action={<NewButton href="/contacts/new" label="New person" />}>
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {[{ key: "", name: "Everyone", n: all }, ...chips.map((c) => ({ key: c, name: c, n: counts[c] ?? 0 }))].map((c) => (
          <button key={c.key} onClick={() => setLabel(c.key)} aria-pressed={label === c.key}
            className={`shrink-0 rounded-full border px-3 py-1 text-sm ${label === c.key ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {c.name} <span className="opacity-60 tabular-nums">{c.n}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-56">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email or company" className={`${inp} !bg-card pl-9`} />
        </div>
        <SelectField aria-label="Owner" className={`${inp} !w-auto !bg-card`} value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">Any owner</option>{user && <option value={user.id}>Mine</option>}<option value="none">No owner</option>
          {team.filter((t) => t.id !== user?.id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
      </div>
      {!rows ? <RowsSkeleton rows={6} /> : shown.length === 0 ? (
        <p className="text-center text-muted-foreground py-16">{q || label || owner ? "No one matches." : "No people yet. New leads and customers show up here automatically."}</p>
      ) : (
        <>
        {/* Phones: one row per person with a call button */}
        <ul className="md:hidden phone-card divide-y divide-border/60 overflow-hidden">
          {shown.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-3.5 py-3">
              <Link href={`/contacts/${c.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={c.name} size="md" />
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{[c.company, c.jobTitle].filter(Boolean).join(" · ") || c.phone || c.email || ""}</span>
                  {parseLabels(c.labels).length > 0 && <span className="mt-1 flex flex-wrap gap-1">{parseLabels(c.labels).slice(0, 2).map((l) => <LabelChip key={l} l={l} />)}</span>}
                </span>
              </Link>
              {c.phone && <a href={`tel:${c.phone}`} aria-label={`Call ${c.name}`} className="m-press grid size-10 shrink-0 place-items-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"><Phone className="w-[18px] h-[18px]" /></a>}
            </li>
          ))}
        </ul>
        <div className={`${card} overflow-x-auto max-md:hidden`}>
          <table className="w-full text-sm min-w-[720px]">
            <thead><tr className="text-left text-xs text-muted-foreground border-b">
              <th className="px-4 py-2.5 font-medium">Name</th><th className="px-3 py-2.5 font-medium">Company</th><th className="px-3 py-2.5 font-medium">Phone</th>
              <th className="px-3 py-2.5 font-medium">Email</th><th className="px-3 py-2.5 font-medium">Labels</th><th className="px-3 py-2.5 font-medium">Owner</th>
            </tr></thead>
            <tbody className="divide-y">
              {shown.map((c) => (
                <tr key={c.id} className="hover:bg-muted/40 cursor-pointer" onClick={() => router.push(`/contacts/${c.id}`)}>
                  <td className="px-4 py-2.5"><Link href={`/contacts/${c.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={c.name} size="sm" /><span className="min-w-0"><span className="block font-medium truncate max-w-56">{c.name}</span>
                      {c.jobTitle && <span className="block text-xs text-muted-foreground truncate max-w-56">{c.jobTitle}</span>}</span></Link></td>
                  <td className="px-3 py-2.5 max-w-48 truncate">{c.companyId ? <Link href={`/contacts/companies/${c.companyId}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{c.company}</Link> : <span className="text-muted-foreground">{c.company ?? ""}</span>}</td>
                  <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">{c.phone ?? ""}</td>
                  <td className="px-3 py-2.5 max-w-52 truncate">{c.email ?? ""}</td>
                  <td className="px-3 py-2.5"><div className="flex flex-wrap gap-1">{parseLabels(c.labels).slice(0, 3).map((l) => <LabelChip key={l} l={l} />)}</div></td>
                  <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{who(c.ownerId)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      {rows && <p className="text-xs text-muted-foreground">{shown.length} of {all} {all === 1 ? "person" : "people"}</p>}
    </ContactsShell>
  );
}
