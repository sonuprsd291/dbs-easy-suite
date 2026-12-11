"use client";

import { useEffect } from "react";

/**
 * Makes the suite behave like a phone app rather than a web page (touch screens only):
 * - Back (Android button/gesture, iPhone edge swipe) closes an open sheet, popup or menu first, instead of leaving the page
 * - no pinch or double-tap zoom (a box can allow it with data-allow-zoom, e.g. a photo viewer)
 * - press-and-hold on buttons, links, tabs and pictures doesn't bring up the browser's menu or select text
 * - installed on an iPhone (no system Back there): swipe in from the left edge to go back
 * - bottom sheets close when dragged down, like a phone's own sheets
 * - pages slide in from the right going deeper, from the left going back, and fade between tabs
 * Mounted once in the root layout.
 */
const OVERLAY = '[role="dialog"],[aria-modal="true"],[data-back-close]';
const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

/** Open overlays, outermost only, in page order (the last one is on top). */
function overlays(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(OVERLAY)].filter((el) => visible(el) && !el.closest("[data-no-back-close]") && !el.parentElement?.closest(OVERLAY));
}

/** A full-screen layer just under the overlay that closes it when tapped (the dimmed backdrop). */
function backdropOf(el: HTMLElement): HTMLElement | null {
  const covers = (x: Element | null): x is HTMLElement => {
    if (!(x instanceof HTMLElement)) return false;
    const s = getComputedStyle(x), r = x.getBoundingClientRect();
    return s.position === "fixed" && r.width >= innerWidth - 1 && r.height >= innerHeight - 1;
  };
  if (covers(el.parentElement)) return el.parentElement;
  for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (covers(s)) return s;
  return null;
}

/** Our own clicks (closing on Back) are never mistaken for a stray tap. */
let synthetic = false;
const press = (el: HTMLElement | null | undefined) => { if (!el) return; synthetic = true; try { el.click(); } finally { synthetic = false; } };

/** Close an overlay the way a person would: Escape, else its close button, else a tap on the backdrop. */
function close(el: HTMLElement) {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
  setTimeout(() => {
    if (!el.isConnected || !visible(el)) return;
    const btn = el.querySelector<HTMLElement>('[aria-label="Close"],[aria-label="Dismiss"],[aria-label^="Close "],[data-close]');
    if (btn) { press(btn); return; }
    press(backdropOf(el));
  }, 60);
}

export function NativeFeel() {
  useEffect(() => {
    const touch = matchMedia("(pointer: coarse)").matches;
    if (!touch) return;
    document.documentElement.classList.add("touch");

    // ── Back closes overlays ──────────────────────────────────────────────
    // One history entry per open overlay (marked __ov). Back pops it and we close the overlay; closing it
    // another way removes the entry again. Entries left behind by a link inside an overlay are skipped.
    let depth = 0, skip = 0, path = location.pathname + location.search, raf = 0;
    let later: ReturnType<typeof setTimeout> | null = null;
    let openedAt = 0;
    const sync = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const here = location.pathname + location.search;
        if (here !== path) { path = here; depth = 0; } // navigated: earlier entries are behind us now
        const n = overlays().length;
        if (n > depth) {
          openedAt = Date.now();
          if (later) { clearTimeout(later); later = null; }
          for (; depth < n; depth++) history.pushState({ ...(history.state ?? {}), __ov: true }, "");
        } else if (n < depth && !later) {
          // Wait a moment: one sheet often closes as another opens (More → Notifications); keep the entry then
          later = setTimeout(() => {
            later = null;
            if (location.pathname + location.search !== path) { path = location.pathname + location.search; depth = 0; return; }
            const now = overlays().length;
            if (now >= depth) return;
            const extra = depth - now;
            depth = now;
            if (history.state?.__ov) { skip += extra; history.go(-extra); }
          }, 250);
        }
      });
    };
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role", "aria-modal", "hidden", "class", "style", "open"] });

    // ── Page motion that says where you went (CSS reads html[data-nav]) and a light tick on tab changes ──
    let navTimer: ReturnType<typeof setTimeout> | null = null;
    const setNav = (k: "forward" | "back" | "tab") => {
      document.documentElement.dataset.nav = k;
      if (navTimer) clearTimeout(navTimer);
      navTimer = setTimeout(() => { delete document.documentElement.dataset.nav; }, 700);
    };
    const tick = () => { try { navigator.vibrate?.(8); } catch { /* no vibration */ } };
    const onNavClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      if (a.closest(".m-bar")) { setNav("tab"); tick(); }
      else if (a.closest('[role="dialog"]')) setNav("tab"); // from the More sheet: a place, not a step deeper
      else setNav("forward");
    };
    document.addEventListener("click", onNavClick, true); // before the link's own handler (it prevents the default)
    // Navigations started in code (a tapped card, a form that saves and opens the record) count as going deeper
    const origPush = history.pushState;
    history.pushState = function (this: History, data: unknown, unused: string, url?: string | URL | null) {
      if (url != null) {
        const to = new URL(String(url), location.href);
        if (to.pathname !== location.pathname && !document.documentElement.dataset.nav) setNav("forward");
      }
      return origPush.call(this, data, unused, url);
    } as History["pushState"];

    const onPop = () => {
      if (skip > 0) { skip--; return; }
      const open = overlays();
      if (open.length && depth > 0) { depth--; close(open[open.length - 1]); return; }
      setNav("back");
      // Landed on an entry an overlay left behind: keep going back
      if (history.state?.__ov && !open.length) { skip = 0; history.back(); }
      path = location.pathname + location.search;
      depth = 0;
    };
    addEventListener("popstate", onPop);

    // ── Lifting the finger that opened a sheet (press and hold) isn't a tap on its backdrop ──
    // (the sheet opened during the touch that this click ends: it's not a new tap)
    let touchAt = 0;
    const markTouch = () => { touchAt = Date.now(); };
    document.addEventListener("touchstart", markTouch, { passive: true, capture: true });
    const ghost = (e: MouseEvent) => {
      if (synthetic || !(openedAt > touchAt && Date.now() - openedAt < 5000)) return;
      const open = overlays(), top = open[open.length - 1];
      if (top && !top.contains(e.target as Node)) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    document.addEventListener("click", ghost, true);

    // ── Bottom sheets: drag down to close (from the handle, or anywhere once the list is scrolled to the top) ──
    let drag: { el: HTMLElement; y0: number; t0: number; scroller: HTMLElement | null; dy: number; on: boolean } | null = null;
    const isSheet = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.bottom >= innerHeight - 2 && r.left <= 1 && r.right >= innerWidth - 1 && r.top > 4; };
    const scrollerOf = (t: Element, stop: HTMLElement) => {
      for (let x: Element | null = t; x && x !== stop; x = x.parentElement) {
        const oy = getComputedStyle(x).overflowY;
        if ((oy === "auto" || oy === "scroll") && x.scrollHeight > x.clientHeight + 1) return x as HTMLElement;
      }
      return null;
    };
    const ds = (e: TouchEvent) => {
      drag = null;
      if (e.touches.length !== 1) return;
      const t = e.target as Element;
      if (t.closest?.("input,textarea,select,[contenteditable=true],[data-no-drag]")) return;
      const el = t.closest?.<HTMLElement>('[role="dialog"]');
      if (!el || !isSheet(el)) return;
      drag = { el, y0: e.touches[0].clientY, t0: Date.now(), scroller: scrollerOf(t, el), dy: 0, on: false };
    };
    const dm = (e: TouchEvent) => {
      if (!drag) return;
      const dy = e.touches[0].clientY - drag.y0;
      if (!drag.on) {
        if (dy < 8 || (drag.scroller && drag.scroller.scrollTop > 0)) { if (dy < -8) drag = null; return; }
        drag.on = true;
        drag.el.style.transition = "none";
      }
      e.preventDefault();
      drag.dy = Math.max(0, dy);
      drag.el.style.transform = `translateY(${drag.dy}px)`;
    };
    const de = () => {
      const d = drag; drag = null;
      if (!d?.on) return;
      const fast = d.dy > 40 && d.dy / Math.max(1, Date.now() - d.t0) > 0.6;
      d.el.style.transition = "transform .2s cubic-bezier(.22,1,.36,1)";
      if (d.dy > Math.min(140, d.el.offsetHeight * 0.3) || fast) {
        d.el.style.transform = "translateY(100%)"; close(d.el);
        setTimeout(() => { if (d.el.isConnected) { d.el.style.transform = ""; } }, 600); // it didn't close (e.g. asked to keep changes)
      }
      else d.el.style.transform = "";
    };
    document.addEventListener("touchstart", ds, { passive: true });
    document.addEventListener("touchmove", dm, { passive: false });
    document.addEventListener("touchend", de, { passive: true });
    document.addEventListener("touchcancel", de, { passive: true });

    // ── No zoom ───────────────────────────────────────────────────────────
    const allowZoom = (e: Event) => !!(e.target as Element | null)?.closest?.("[data-allow-zoom]");
    const noGesture = (e: Event) => { if (!allowZoom(e)) e.preventDefault(); }; // iPhone pinch
    const noPinch = (e: TouchEvent) => { if (e.touches.length > 1 && !allowZoom(e)) e.preventDefault(); };
    document.addEventListener("gesturestart", noGesture as EventListener);
    document.addEventListener("gesturechange", noGesture as EventListener);
    document.addEventListener("touchmove", noPinch, { passive: false });

    // ── Press and hold: no browser menu on app controls (text you can type in or read keeps it) ──
    const onMenu = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest || t.closest("input,textarea,[contenteditable=true],[data-allow-context]")) return;
      if (t.closest("a,button,img,svg,label,nav,[role=button],[role=tab],[role=menuitem],[role=option]")) e.preventDefault();
    };
    document.addEventListener("contextmenu", onMenu);

    // ── iPhone home-screen app: swipe in from the left edge to go back (Safari's own gesture isn't there) ──
    const ios = (navigator as unknown as { standalone?: boolean }).standalone === true;
    let edge: { x: number; y: number; on: boolean } | null = null;
    let cue: HTMLDivElement | null = null;
    const cueAt = (dx: number) => {
      if (!cue) {
        cue = document.createElement("div");
        cue.setAttribute("aria-hidden", "true");
        cue.style.cssText = "position:fixed;left:0;top:50%;z-index:9999;width:36px;height:36px;margin-top:-18px;border-radius:999px;display:grid;place-items:center;" +
          "background:var(--card,#fff);color:var(--foreground,#0f172a);box-shadow:0 4px 14px rgba(15,23,42,.25);pointer-events:none;transition:opacity .15s";
        cue.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
        document.body.appendChild(cue);
      }
      cue.style.transform = `translateX(${Math.min(dx, 90) - 40}px)`;
      cue.style.opacity = String(Math.min(1, dx / 70));
    };
    const dropCue = () => { cue?.remove(); cue = null; };
    const es = (e: TouchEvent) => { const p = e.touches[0]; edge = ios && e.touches.length === 1 && p.clientX < 22 && history.length > 1 ? { x: p.clientX, y: p.clientY, on: false } : null; };
    const em = (e: TouchEvent) => {
      if (!edge) return;
      const p = e.touches[0], dx = p.clientX - edge.x, dy = Math.abs(p.clientY - edge.y);
      if (!edge.on && (dy > 30 || dx < -5)) { edge = null; dropCue(); return; }
      if (dx > 12) { edge.on = true; cueAt(dx); }
    };
    const ee = (e: TouchEvent) => {
      if (edge?.on) { const dx = e.changedTouches[0].clientX - edge.x; if (dx > 70) history.back(); }
      edge = null; dropCue();
    };
    if (ios) {
      document.addEventListener("touchstart", es, { passive: true });
      document.addEventListener("touchmove", em, { passive: true });
      document.addEventListener("touchend", ee, { passive: true });
      document.addEventListener("touchcancel", ee, { passive: true });
    }

    return () => {
      mo.disconnect(); cancelAnimationFrame(raf); if (later) clearTimeout(later); if (navTimer) clearTimeout(navTimer);
      document.removeEventListener("click", onNavClick, true);
      history.pushState = origPush;
      removeEventListener("popstate", onPop);
      document.removeEventListener("gesturestart", noGesture as EventListener);
      document.removeEventListener("gesturechange", noGesture as EventListener);
      document.removeEventListener("touchmove", noPinch);
      document.removeEventListener("contextmenu", onMenu);
      document.removeEventListener("click", ghost, true);
      document.removeEventListener("touchstart", markTouch, true);
      document.removeEventListener("touchstart", ds); document.removeEventListener("touchmove", dm);
      document.removeEventListener("touchend", de); document.removeEventListener("touchcancel", de);
      document.removeEventListener("touchstart", es); document.removeEventListener("touchmove", em);
      document.removeEventListener("touchend", ee); document.removeEventListener("touchcancel", ee);
      dropCue();
    };
  }, []);
  return null;
}
