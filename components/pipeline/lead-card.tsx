"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Phone, MessageSquare, GripVertical } from "lucide-react";
import { Lead } from "./pipeline-board";

const SOURCE_COLORS: Record<Lead["source"], string> = {
  meta: "bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300",
  google: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300",
  whatsapp: "bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300",
  form: "bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-300",
  manual: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
};

const SOURCE_LABELS: Record<Lead["source"], string> = {
  meta: "Meta",
  google: "Google",
  whatsapp: "WhatsApp",
  form: "Form",
  manual: "Manual",
};

interface Props {
  lead: Lead;
  isDragging?: boolean;
  onOpen?: (lead: Lead) => void;
}

export function LeadCard({ lead, isDragging, onOpen }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging: isSorting } = useSortable({
    id: lead.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`bg-card rounded-lg border p-3 transition-shadow select-none ${
        isDragging || isSorting ? "opacity-50 shadow-lg rotate-2" : "hover:shadow-md"
      }`}
    >
      <div className="flex items-start gap-1">
        {/* Drag handle only */}
        <button
          {...attributes}
          {...listeners}
          className="mt-0.5 p-0.5 rounded text-muted-foreground/40 hover:text-muted-foreground cursor-grab active:cursor-grabbing shrink-0"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>

        {/* Clickable content */}
        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onOpen?.(lead)}>
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-900 flex items-center justify-center shrink-0">
                <span className="text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                  {lead.name.charAt(0)}
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{lead.name}</p>
                <p className="text-xs text-muted-foreground truncate">{lead.company}</p>
              </div>
            </div>
            <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${SOURCE_COLORS[lead.source]}`}>
              {SOURCE_LABELS[lead.source]}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">
              ₹{lead.value >= 100000
                ? `${(lead.value / 100000).toFixed(1)}L`
                : `${(lead.value / 1000).toFixed(0)}K`}
            </span>
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <button className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
                <Phone className="w-3 h-3" />
              </button>
              <button className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
                <MessageSquare className="w-3 h-3" />
              </button>
            </div>
          </div>

          <p className="text-[10px] text-muted-foreground mt-1">
            Added {new Date(lead.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
          </p>
        </div>
      </div>
    </div>
  );
}
