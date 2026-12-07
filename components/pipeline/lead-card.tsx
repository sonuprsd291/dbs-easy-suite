"use client";

import { prettyValue } from "@/lib/pretty-value";
import { memo, useRef } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Phone, MessageSquare, GripVertical } from "lucide-react";
import { Lead } from "./pipeline-board";
import { useTeam, initials } from "@/components/auth/use-team";
import { useCardView } from "./card-view";
import { coOwnerIds, useBranches } from "./use-branches";
import { MapPin } from "lucide-react";
import { getValue } from "@/lib/lead-fields";

export const SOURCE_COLORS: Record<Lead["source"], string> = {
  meta: "bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300",
  google: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300",
  whatsapp: "bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300",
  form: "bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-300",
  manual: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
  instagram: "bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300",
  facebook: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
};

export const SOURCE_LABELS: Record<Lead["source"], string> = {
  meta: "Meta",
  google: "Google",
  whatsapp: "WhatsApp",
  form: "Form",
  manual: "Manual",
  instagram: "Instagram",
  facebook: "Facebook",
};

export function formatValue(v: number) {
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(1)}Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
  if (v >= 1000) return `₹${(v / 1000).toFixed(0)}K`;
  return `₹${v}`;
}

/** Stops a press on a button/link inside the card from starting a drag. */
const noDrag = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
};

/** Pure card UI (no drag hooks) — used for the drag preview too. */
export function LeadCardView({ lead, lifted }: { lead: Lead; lifted?: boolean }) {
  const digits = (lead.phone || "").replace(/\D/g, "");
  const team = useTeam();
  const owner = team.find((t) => t.id === lead.assignedTo);
  const coOwners = coOwnerIds(lead).map((id) => team.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t);
  const { view, fields } = useCardView();
  const branches = useBranches();
  const branchOf = lead.branchId ? branches.find((b) => b.id === lead.branchId)?.name : undefined;
  const branch = view.branch ? branchOf : undefined;
  const extras = view.extra.map((key) => { const def = fields.find((f) => f.key === key); const raw = getValue(lead as unknown as Record<string, unknown>, key); if (!def || !raw) return null; return { key, label: def.label, value: def.type === "date" && !isNaN(Date.parse(raw)) ? new Date(raw).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : prettyValue(raw) }; }).filter((x): x is { key: string; label: string; value: string } => !!x);
  return (
    <div
      className={`bg-card rounded-lg border p-3 select-none fade-in-fast transition-shadow ${
        lifted ? "shadow-xl rotate-2 ring-2 ring-indigo-400/60 cursor-grabbing" : "hover:shadow-md cursor-grab active:cursor-grabbing"
      }`}
    >
      <div className="flex items-start gap-1">
        <GripVertical className="w-3.5 h-3.5 mt-0.5 shrink-0 text-muted-foreground/40" aria-hidden />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0">
                <span className="text-indigo-700 dark:text-indigo-300 text-xs font-semibold">{lead.name.charAt(0).toUpperCase()}</span>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{lead.name}</p>
                {view.company && lead.company && <p className="text-xs text-muted-foreground truncate">{lead.company}</p>}
              </div>
            </div>
            {view.source && (
              <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${SOURCE_COLORS[lead.source] ?? SOURCE_COLORS.manual}`}>
                {SOURCE_LABELS[lead.source] ?? lead.source}
              </span>
            )}
          </div>

          {(view.value || (view.actions && digits)) && <div className="flex items-center justify-between">
            {view.value ? <span className={`text-sm font-semibold ${lead.value ? "" : "max-md:invisible"}`}>{formatValue(lead.value)}</span> : <span />}
            {view.actions && digits && (
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <a {...noDrag} href={`tel:${lead.phone}`} title="Call" className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
                  <Phone className="w-3 h-3" />
                </a>
                <a {...noDrag} href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" title="WhatsApp" className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-green-600 transition-colors">
                  <MessageSquare className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>}

          {extras.length > 0 && (
            <dl className="mt-2 space-y-0.5 border-t pt-2">
              {extras.map((x) => (
                <div key={x.key} className="text-xs min-w-0" title={`${x.label}: ${x.value}`}>
                  <dt className="inline text-muted-foreground">{x.label.replace(/\?$/, "")}: </dt>
                  <dd className="inline break-words line-clamp-2">{x.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {branch && (
            <p className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground" title={`Branch: ${branch}`}>
              <MapPin className="w-2.5 h-2.5 shrink-0" aria-hidden /><span className="truncate">{branch}</span>
            </p>
          )}
          {(view.date || view.owner) && <div className="flex items-center justify-between mt-1">
            {view.date ? (
              <p className="text-[10px] text-muted-foreground">
                Added {new Date(lead.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
              </p>
            ) : <span />}
            {view.owner && (owner ? (
              <span className="flex items-center -space-x-1.5" title={`Owner: ${[owner, ...coOwners].map((t) => t.name).join(", ")}`}>
                {[owner, ...coOwners].slice(0, 3).map((t) => <span key={t.id} className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 text-[9px] font-semibold flex items-center justify-center ring-2 ring-card">{initials(t.name)}</span>)}
                {coOwners.length > 2 && <span className="w-5 h-5 rounded-full bg-muted text-[9px] font-semibold flex items-center justify-center ring-2 ring-card">+{coOwners.length - 2}</span>}
              </span>
            ) : (
              branchOf ? <span className="text-[10px] text-muted-foreground truncate max-w-[50%]" title={`No single owner: the ${branchOf} team has it`}>{branchOf} team</span>
                : <span className="text-[10px] text-amber-600 dark:text-amber-400">Unassigned</span>
            ))}
          </div>}
        </div>
      </div>
    </div>
  );
}

interface Props {
  lead: Lead;
  onOpen?: (lead: Lead) => void;
}

/** Draggable card: grab anywhere to move it; a plain click opens the lead. */
/** Memoised: typing in search or a poll that changes nothing doesn't re-render every card */
export const LeadCard = memo(function LeadCard({ lead, onOpen }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: lead.id });
  const wasDragging = useRef(false);
  if (isDragging) wasDragging.current = true;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-label={`${lead.name}. Press space to move, Enter to open.`}
      onClick={() => {
        // Ignore the click that can follow a drop
        if (wasDragging.current) { wasDragging.current = false; return; }
        onOpen?.(lead);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen?.(lead);
        else listeners?.onKeyDown?.(e);
      }}
      className={`outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg ${isDragging ? "opacity-30" : ""}`}
    >
      <LeadCardView lead={lead} />
    </div>
  );
});
