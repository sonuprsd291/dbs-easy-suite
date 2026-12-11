"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Maximize2, MessagesSquare, Minus } from "lucide-react";
import { createContext, Suspense, useContext, useRef, useState, type ReactNode, type RefObject } from "react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { appsForUser } from "@/lib/apps";
import { chatHref, type ChatRecord } from "@/lib/team-chat-types";
import { ChatSurface } from "./team-chat";
import { useChatViewport } from "./use-chat-viewport";

const ChatLauncher = createContext<((record: ChatRecord) => void) | null>(null);
const PUBLIC_PAGES = ["/login", "/setup", "/form", "/i", "/p"];

export const useChatLauncher = () => useContext(ChatLauncher);

export function FloatingChatProvider({ children }: { children: ReactNode }) {
  const { modules } = usePublicConfig();
  const { user } = useCurrentUser();
  const allowed = appsForUser(modules, user).length > 0;
  const [selection, setSelection] = useState({ thread: "", share: null as ChatRecord | null });
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const launch = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  function show(record?: ChatRecord) {
    if (record) setSelection(current => ({ ...current, share: record }));
    setStarted(true);
    setOpen(true);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function minimize() {
    setOpen(false);
    requestAnimationFrame(() => launch.current?.focus());
  }

  return (
    <ChatLauncher.Provider value={allowed ? show : null}>
      {children}
      {allowed && (
        <Suspense fallback={null}>
          <ChatWindow selection={selection} open={open} started={started} launch={launch} heading={heading}
            show={() => show()} minimize={minimize}
            onSelect={thread => setSelection(current => ({ ...current, thread }))}
            onClearShare={(thread, share) => setSelection(current => current.thread === thread
              && current.share?.kind === share.kind && current.share.id === share.id ? { ...current, share: null } : current)} />
        </Suspense>
      )}
    </ChatLauncher.Provider>
  );
}

function ChatWindow({ selection, open, started, launch, heading, show, minimize, onSelect, onClearShare }: {
  selection: { thread: string; share: ChatRecord | null };
  open: boolean;
  started: boolean;
  launch: RefObject<HTMLButtonElement | null>;
  heading: RefObject<HTMLHeadingElement | null>;
  show: () => void;
  minimize: () => void;
  onSelect: (thread: string) => void;
  onClearShare: (thread: string, share: ChatRecord) => void;
}) {
  const pathname = usePathname();
  const isFullPage = pathname === "/team-chat";
  // Pages with their own action bar at the bottom on phones
  const hasActionBar = pathname === "/crm/leads/new";
  // The inbox has its own message box in the bottom-right corner; Team Chat stays in the sidebar there
  const ownComposer = pathname.startsWith("/crm/inbox") || pathname.startsWith("/crm/social") || pathname === "/email";
  const visible = open && !isFullPage;
  const panel = useRef<HTMLElement>(null);
  useChatViewport(panel, visible);
  if (PUBLIC_PAGES.some(path => pathname === path || pathname.startsWith(path + "/"))) return null;

  return (
    <>
      {!isFullPage && !open && !ownComposer && (
        <button ref={launch} type="button" onClick={show} aria-controls={started ? "floating-team-chat" : undefined} aria-expanded={false}
          className={`team-chat-launcher max-md:hidden ${hasActionBar ? "max-lg:hidden " : ""}fixed right-4 bottom-[calc(var(--mobile-chat-dock)+0.75rem)] z-40 inline-flex size-12 items-center justify-center gap-2 rounded-full bg-indigo-600 text-sm md:w-auto md:px-4 font-semibold text-white shadow-lg ring-1 ring-white/10 hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 md:bottom-4 md:right-5`}>
          <MessagesSquare aria-hidden className="size-5" /><span className="sr-only md:not-sr-only">Team Chat</span>
        </button>
      )}
      {started && (
        <section ref={panel} id="floating-team-chat" aria-labelledby="floating-team-chat-title" hidden={!visible}
          className={`team-chat-window fixed inset-x-2 z-40 flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl md:inset-x-auto md:bottom-4 md:right-5 md:h-[min(35rem,calc(100dvh-2rem))] md:w-96 ${visible ? "flex" : "hidden"}`}
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); minimize(); } }}>
          <header className="flex shrink-0 items-center gap-2.5 border-b bg-card px-3 py-1.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"><MessagesSquare aria-hidden className="size-[17px]" /></span>
            <h2 ref={heading} tabIndex={-1} id="floating-team-chat-title" className="mr-auto text-sm font-semibold focus:outline-none">Team Chat</h2>
            <Link href={chatHref(selection.thread, selection.share)} aria-label="Open full Team Chat" title="Open full Team Chat" className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground md:size-9">
              <Maximize2 aria-hidden className="size-4" />
            </Link>
            <button type="button" aria-label="Minimize Team Chat" title="Minimize Team Chat" onClick={minimize} className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground md:size-9">
              <Minus aria-hidden className="size-4" />
            </button>
          </header>
          <ChatSurface selection={selection} compact active={visible} onSelect={onSelect} onClearShare={onClearShare} />
        </section>
      )}
    </>
  );
}
