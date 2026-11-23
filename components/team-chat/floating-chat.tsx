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

const ChatLauncher = createContext<((record: ChatRecord) => void) | null>(null);
const PUBLIC_PAGES = ["/login", "/setup", "/form", "/i"];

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
  const visible = open && !isFullPage;
  if (PUBLIC_PAGES.some(path => pathname === path || pathname.startsWith(path + "/"))) return null;

  return (
    <>
      {!isFullPage && !open && (
        <button ref={launch} type="button" onClick={show} aria-controls={started ? "floating-team-chat" : undefined} aria-expanded={false}
          className="fixed right-4 bottom-[calc(var(--mobile-nav-h)+0.75rem)] z-40 inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-indigo-700 md:bottom-4 md:right-5">
          <MessagesSquare aria-hidden className="size-5" /> Team Chat
        </button>
      )}
      {started && (
        <section id="floating-team-chat" aria-labelledby="floating-team-chat-title" hidden={!visible}
          className={`fixed right-3 bottom-[calc(var(--mobile-nav-h)+0.75rem)] z-40 h-[min(33rem,calc(100dvh-var(--mobile-nav-h)-1.5rem))] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl md:bottom-4 md:right-5 md:h-[min(33rem,calc(100dvh-2rem))] ${visible ? "flex" : "hidden"}`}
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); minimize(); } }}>
          <header className="flex shrink-0 items-center gap-2 border-b bg-muted/35 px-3 py-2">
            <MessagesSquare aria-hidden className="size-4 text-indigo-600 dark:text-indigo-300" />
            <h2 ref={heading} tabIndex={-1} id="floating-team-chat-title" className="mr-auto text-sm font-semibold focus:outline-none">Team Chat</h2>
            <Link href={chatHref(selection.thread, selection.share)} aria-label="Open full Team Chat" title="Open full Team Chat" className="rounded-md p-2 hover:bg-muted">
              <Maximize2 aria-hidden className="size-4" />
            </Link>
            <button type="button" aria-label="Minimize Team Chat" title="Minimize Team Chat" onClick={minimize} className="rounded-md p-2 hover:bg-muted">
              <Minus aria-hidden className="size-4" />
            </button>
          </header>
          <ChatSurface selection={selection} compact active={visible} onSelect={onSelect} onClearShare={onClearShare} />
        </section>
      )}
    </>
  );
}
