"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { noteNavigation } from "./scrollMemory";

/** Counts client-side route changes so "Back" can tell an in-app previous page from a direct deep link. */
export function NavTracker() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    noteNavigation();
  }, [pathname]);
  return null;
}
