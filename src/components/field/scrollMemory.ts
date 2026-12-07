"use client";

import type { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Remembers the list scroll position per page key (sessionStorage) and restores it when the page is shown again
 * (Back/refresh). Desktop: the Explore side panel scrolls; mobile: the document scrolls.
 */
export function useScrollMemory(key: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const panel = document.querySelector<HTMLElement>("[data-panel]");
    const usePanel = !!panel && getComputedStyle(panel).overflowY !== "visible" && panel.scrollHeight > panel.clientHeight;
    const k = `soundscape.scroll.${key}`;
    try {
      const v = Number(sessionStorage.getItem(k));
      if (Number.isFinite(v) && v > 0) {
        requestAnimationFrame(() => {
          if (usePanel) panel!.scrollTop = v;
          else window.scrollTo({ top: v });
        });
      }
    } catch {
      /* storage unavailable */
    }
    const save = () => {
      try {
        sessionStorage.setItem(k, String(usePanel ? panel!.scrollTop : window.scrollY));
      } catch {
        /* ignore */
      }
    };
    const target: HTMLElement | Window = usePanel ? panel! : window;
    let t = 0;
    const onScroll = () => {
      window.clearTimeout(t);
      t = window.setTimeout(save, 120);
    };
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      save();
      window.clearTimeout(t);
      target.removeEventListener("scroll", onScroll);
    };
  }, [key, ready]);
}

let inAppNavigations = 0;
/** Called on every client-side route change (see NavTracker). */
export function noteNavigation() {
  inAppNavigations++;
}

/**
 * Browser Back when the previous entry is inside this app (it restores the map view, filters and scroll from its URL);
 * after a direct deep link there is no app history, so go to the map home instead of leaving the site.
 */
export function goBack(router: ReturnType<typeof useRouter>, fallback = "/explore") {
  if (inAppNavigations > 0 && window.history.length > 1) router.back();
  else router.push(fallback);
}
