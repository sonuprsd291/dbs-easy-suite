"use client";

import { useEffect, type RefObject } from "react";

/** Keep mobile chat within the visible part of the screen while the keyboard is open. */
export function useChatViewport(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    const element = ref.current;
    const viewport = window.visualViewport;
    if (!active || !element || !viewport) return;
    function resize() {
      if (!element || !viewport) return;
      const obscured = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      element.style.setProperty("--chat-keyboard-inset", `${obscured > 60 && viewport.scale === 1 ? obscured : 0}px`);
      element.style.setProperty("--chat-visible-height", `${viewport.scale === 1 ? viewport.height : window.innerHeight}px`);
    }
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      element.style.removeProperty("--chat-keyboard-inset");
      element.style.removeProperty("--chat-visible-height");
    };
  }, [active, ref]);
}
