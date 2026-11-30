/**
 * Appearance: Auto (local clock) · Daylight · Nighttime.
 * Auto rule: 06:00–17:59 → Daylight, 18:00–05:59 → Nighttime (browser local time; not sunrise/sunset).
 */
export type AppearancePref = "auto" | "day" | "night";
export type Theme = "day" | "night";

export const APPEARANCE_KEY = "soundscape_appearance_v04";

export function themeFor(pref: AppearancePref, now: Date = new Date()): Theme {
  if (pref !== "auto") return pref;
  const h = now.getHours();
  return h >= 6 && h < 18 ? "day" : "night";
}

/** Runs before hydration (inlined in <head>) so the first paint already uses the right theme. */
export const APPEARANCE_BOOT_SCRIPT = `(function(){try{var p=localStorage.getItem('${APPEARANCE_KEY}');if(p!=='day'&&p!=='night')p='auto';var h=new Date().getHours();var t=p==='auto'?(h>=6&&h<18?'day':'night'):p;var d=document.documentElement;d.dataset.theme=t;d.dataset.appearance=p;}catch(e){document.documentElement.dataset.theme='day';}})();`;
