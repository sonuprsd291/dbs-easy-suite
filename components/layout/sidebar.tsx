"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Kanban, Users, MessageSquare, Settings, ChevronDown } from "lucide-react";

const NAV = [
  { icon: Kanban, label: "Pipeline", href: "/pipeline" },
  { icon: Users, label: "Leads", href: "/pipeline" }, // future page
  { icon: MessageSquare, label: "WhatsApp", href: "/inbox" },
  { icon: Settings, label: "Settings", href: "/pipeline" }, // future page
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-56 shrink-0 bg-background border-r flex flex-col h-full">
      <div className="p-4 border-b">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center">
            <span className="text-white text-xs font-bold">C</span>
          </div>
          <span className="font-semibold text-sm">CRM Pro</span>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {NAV.map(({ icon: Icon, label, href }) => {
          const active = pathname.startsWith(href === "/pipeline" ? "/pipeline" : href);
          return (
            <Link
              key={label}
              href={href}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                active && href !== "/pipeline" || (href === "/pipeline" && pathname.startsWith("/pipeline"))
                  ? "bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-medium"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t">
        <button className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-accent text-sm">
          <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center">
            <span className="text-white text-xs font-medium">A</span>
          </div>
          <span className="flex-1 text-left text-sm">Admin</span>
          <ChevronDown className="w-3 h-3 text-muted-foreground" />
        </button>
      </div>
    </aside>
  );
}
