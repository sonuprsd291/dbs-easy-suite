"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePhoneAction } from "@/components/mobile/phone-action";

import { Plus, Search } from "lucide-react";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useShortcutActions } from "@/components/shortcuts/shortcuts";
import { GST_STATES } from "@/lib/gst";
import { Avatar, ContactsShell, LabelChip, NewButton, card, inp, parseLabels, type CompanyRow, type Team } from "./shared";
import { SelectField } from "@/components/ui/select-field";

const LABELS = ["Customer", "Prospect", "Vendor", "Partner"];

/** Contacts → Companies: every business you deal with */
export function CompaniesList() {
  usePhoneAction({ label: "New company", icon: Plus, href: "/contacts/companies/new" });
  const router = useRouter();
  const { user } = useCurrentUser();
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [team, setTeam] = useState<Team>([]);
  const [q, setQ] = useState("");
  const [label, setLabel] = useState("");
  const [owner, setOwner] = useState("");
  useShortcutActions({ new: () => router.push("/contacts/companies/new") });
  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await fetch(`/api/companies?withTeam=1${q ? `&q=${encodeURIComponent(q)}` : ""}`, { cache: "no-store" });
      if (r.ok) { const d = await r.json(); setRows(d.companies); setTeam(d.team ?? []); }
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q]);
  const all = rows ?? [];
  const counts = Object.fromEntries([...new Set([...LABELS, ...all.flatMap((r) => parseLabels(r.labels))])].map((l) => [l, all.filter((r) => parseLabels(r.labels).some((x) => x.toLowerCase() === l.toLowerCase())).length]));
  const shown = all.filter((r) => (!label || parseLabels(r.labels).some((x) => x.toLowerCase() === label.toLowerCase())) && (!owner || (owner === "none" ? !r.ownerId : r.ownerId === owner)));
  const who = (id: string | null | undefined) => team.find((t) => t.id === id)?.name ?? "";
  const state = (c: string | null | undefined) => GST_STATES.find((s) => s.code === c)?.name ?? "";

  return (
    <ContactsShell action={<NewButton href="/contacts/companies/new" label="New company" />}>
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {[{ key: "", n: all.length }, ...Object.entries(counts).map(([key, n]) => ({ key, n }))].map((c) => (
          <button key={c.key} onClick={() => setLabel(c.key)} aria-pressed={label === c.key}
            className={`shrink-0 rounded-full border px-3 py-1 text-sm ${label === c.key ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:text-foreground"}`}>
            {c.key || "All companies"} <span className="opacity-60 tabular-nums">{c.n}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-56">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, GSTIN, phone, email or website" className={`${inp} !bg-card pl-9`} />
        </div>
        <SelectField aria-label="Owner" className={`${inp} !w-auto !bg-card`} value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">Any owner</option>{user && <option value={user.id}>Mine</option>}<option value="none">No owner</option>
          {team.filter((t) => t.id !== user?.id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
      </div>
      {!rows ? <RowsSkeleton rows={6} /> : shown.length === 0 ? (
        <p className="text-center text-muted-foreground py-16">{q || label || owner ? "No company matches." : "No companies yet. Add one, or type a company on a person and it's created for you."}</p>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-sm min-w-[760px]">
            <thead><tr className="text-left text-xs text-muted-foreground border-b">
              <th className="px-4 py-2.5 font-medium">Company</th><th className="px-3 py-2.5 font-medium">Industry</th><th className="px-3 py-2.5 font-medium text-right">People</th>
              <th className="px-3 py-2.5 font-medium">Phone</th><th className="px-3 py-2.5 font-medium">Location</th><th className="px-3 py-2.5 font-medium">GSTIN</th>
              <th className="px-3 py-2.5 font-medium">Labels</th><th className="px-3 py-2.5 font-medium">Owner</th>
            </tr></thead>
            <tbody className="divide-y">
              {shown.map((c) => (
                <tr key={c.id} className="hover:bg-muted/40 cursor-pointer" onClick={() => router.push(`/contacts/companies/${c.id}`)}>
                  <td className="px-4 py-2.5"><Link href={`/contacts/companies/${c.id}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={c.name} company size="sm" /><span className="min-w-0"><span className="block font-medium truncate max-w-56">{c.name}</span>
                      {c.website && <span className="block text-xs text-muted-foreground truncate max-w-56">{c.website.replace(/^https?:\/\//, "")}</span>}</span></Link></td>
                  <td className="px-3 py-2.5 text-muted-foreground">{c.industry ?? ""}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.contactCount ?? 0}</td>
                  <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">{c.phone ?? ""}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{[c.billingCity, state(c.billingState)].filter(Boolean).join(", ")}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">{c.gstin ?? ""}</td>
                  <td className="px-3 py-2.5"><div className="flex flex-wrap gap-1">{parseLabels(c.labels).slice(0, 3).map((l) => <LabelChip key={l} l={l} />)}</div></td>
                  <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{who(c.ownerId)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && <p className="text-xs text-muted-foreground">{shown.length} of {all.length} {all.length === 1 ? "company" : "companies"}</p>}
    </ContactsShell>
  );
}
