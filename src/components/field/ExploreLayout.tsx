"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EMOTION_STYLES, emotionLabel } from "@/lib/domain/emotions";
import { shortLabel } from "@/lib/domain/fieldLayout";
import { EMOTIONS, type Emotion } from "@/lib/domain/types";
import { pointInPolygon } from "@/lib/fields/geometry";
import { KAIST_FIELD } from "@/lib/fields/kaist";
import { KAIST_HUBS } from "@/lib/fields/kaistSeed.generated";
import type { MoodPoint } from "@/lib/map/moodLayer";
import { useApp } from "../AppProvider";
import { AppearanceControl } from "../AppShell";
import { cx, EmotionDot, Icon, Logo, Notice, Spinner } from "../ui";
import { FieldProvider, parseMood, useField } from "./FieldData";
import type { MapView } from "./FieldMap";
import { dropDepth } from "@/lib/mood/intensity";

const FieldMap = dynamic(() => import("./FieldMap"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center"><Spinner label="Loading map…" /></div>,
});

/** Initial viewport: the 10 starter hubs plus a small margin (≈60 m). Viewport only — never authorization. */
const FIT: [[number, number], [number, number]] = (() => {
  const lats = KAIST_HUBS.map((h) => h.lat);
  const lngs = KAIST_HUBS.map((h) => h.lng);
  return [[Math.min(...lats) - 0.0006, Math.min(...lngs) - 0.0007], [Math.max(...lats) + 0.0006, Math.max(...lngs) + 0.0007]];
})();

/** Desktop: hovering/focusing a list row highlights its source place on the (same, persistent) map. */
const HoverCtx = createContext<(routeId: string | null) => void>(() => undefined);
export const useHighlightPlace = () => useContext(HoverCtx);

export function parseAt(v: string | null): MapView | null {
  if (!v) return null;
  const [lat, lng, zoom] = v.split(",").map(Number);
  if (![lat, lng, zoom].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || zoom < 3 || zoom > 20) return null;
  return { lat, lng, zoom };
}

export function ExploreLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="grid h-dvh place-items-center"><Spinner label="Opening the KAIST Shared Field…" /></div>}>
      <FieldProvider>
        <ExploreFrame>{children}</ExploreFrame>
      </FieldProvider>
    </Suspense>
  );
}

function ExploreFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/explore";
  const sp = useSearchParams();
  const router = useRouter();
  const { theme, status, log } = useApp();
  const field = useField();
  const isHome = pathname === "/explore";
  /** full-page routes: the map stays mounted (hidden) so it isn't re-created when the person goes back */
  const standalone = pathname.startsWith("/explore/contributors");
  const placeMatch = pathname.match(/^\/explore\/places\/([^/?#]+)/);
  const routePlace = placeMatch ? decodeURIComponent(placeMatch[1]) : null;
  const selectedKey = routePlace ?? (pathname.startsWith("/explore/pickup") ? sp.get("place") : null);
  const mood = parseMood(sp.get("mood"));
  const urlView = isHome ? parseAt(sp.get("at")) : null;
  const [initialView] = useState(() => urlView);
  const [view, setView] = useState<{ km: number; mode: "far" | "mid" | "near"; lat: number; lng: number; zoom: number } | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [reset, setReset] = useState(0);
  const [desktop, setDesktop] = useState(false);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const highlight = useCallback((k: string | null) => setHoverKey(k), []);
  useEffect(() => setHoverKey(null), [pathname]);
  const opened = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    if (!opened.current && field.drops) {
      opened.current = true;
      log("explore_opened", { field: field.fieldKey, places: field.places.length });
    }
  }, [field.drops, field.fieldKey, field.places.length, log]);

  const visible = useMemo(() => (field.drops ?? []).filter((d) => !mood || d.emotion === mood), [field.drops, mood]);
  const totalSongs = useMemo(() => field.places.reduce((n, p) => n + p.count, 0), [field.places]);
  const points: MoodPoint[] = useMemo(() => {
    const by = new Map<string, { p: (typeof field.places)[number]; entries: MoodPoint["entries"]; count: number }>();
    for (const d of visible) {
      const key = d.place.catalogKey ?? d.place.id;
      const p = field.placeByRoute.get(key);
      if (!p) continue;
      const cur = by.get(key) ?? { p, entries: [], count: 0 };
      cur.entries.push({ emotion: d.emotion, at: d.createdAt, weight: Math.max(1, d.items.length), depth: dropDepth(d) });
      cur.count += Math.max(1, d.items.length);
      by.set(key, cur);
    }
    return [...by.values()].map(({ p, entries, count }) => ({
      key: p.routeId, name: shortLabel(p.name), lat: p.lat, lng: p.lng, count, entries,
      extra: mood ? `${count} of ${p.count} songs here are ${emotionLabel(mood)}` : `${p.drops.length} ${p.drops.length === 1 ? "Drop" : "Drops"}`,
    }));
  }, [visible, field.placeByRoute, mood]);
  const matchedSongs = points.reduce((n, p) => n + p.count, 0);

  /** Keep the map view in the home URL (replace, not push) so Back and refresh restore it exactly. */
  const onView = useCallback(
    (v: MapView & { km: number; mode: "far" | "mid" | "near" }) => {
      setView(v);
      if (window.location.pathname !== "/explore") return;
      const at = `${v.lat.toFixed(6)},${v.lng.toFixed(6)},${v.zoom.toFixed(2)}`;
      const u = new URL(window.location.href);
      const cur = parseAt(u.searchParams.get("at"));
      // ignore sub-metre drift from pixel rounding when Leaflet restores a fractional zoom (keeps Back/refresh stable)
      if (cur && Math.abs(cur.lat - v.lat) < 2e-5 && Math.abs(cur.lng - v.lng) < 2e-5 && Math.abs(cur.zoom - v.zoom) < 0.01) return;
      u.searchParams.set("at", at);
      window.history.replaceState(window.history.state, "", `${u.pathname}?${u.searchParams.toString()}`);
    },
    [],
  );

  const setMood = (m: Emotion | null) => {
    const u = new URLSearchParams(sp.toString());
    if (m) u.set("mood", m);
    else u.delete("mood");
    router.replace(`${pathname}${u.toString() ? `?${u}` : ""}`, { scroll: false });
  };

  const pickupHref = (() => {
    const u = new URLSearchParams();
    if (mood) u.set("mood", mood);
    if (selectedKey) u.set("place", selectedKey);
    return `/explore/pickup${u.toString() ? `?${u}` : ""}`;
  })();
  const away = view ? !pointInPolygon(view.lat, view.lng, KAIST_FIELD.boundary) || view.km > 6 : false;

  return (
    <div className={cx("explore-root flex flex-col", isHome ? "explore-fixed" : "explore-sub", standalone && "explore-standalone")}>
      <a href="#explore-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[2000] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <ExploreHeader />
      {status.kind === "error" && (
        <div className="px-4 pt-2"><Notice tone="error" title="Soundscape isn't fully configured">{status.message}</Notice></div>
      )}
      <div className="explore-body flex min-h-0 flex-1">
        <section className={cx("map-col min-h-0 min-w-0 flex-1 flex-col", isHome ? "flex" : standalone ? "hidden" : "hidden lg:flex")} aria-label="KAIST Shared Field">
          {isHome && <h1 className="sr-only">KAIST Shared Field</h1>}
          <div className="grid gap-2 px-3 pb-2 pt-2 sm:px-4">
            <Link href={pickupHref} className="search-entry" aria-label="Search songs, artists, places and moods in the KAIST Shared Field">
              <Icon name="search" className="h-[18px] w-[18px] shrink-0" />
              <span className="truncate">Search songs, places, moods…</span>
            </Link>
            <div className="scroll-x" role="group" aria-label="Filter the map by feeling">
              <button type="button" className="chip" aria-pressed={!mood} onClick={() => setMood(null)}>All feelings</button>
              {EMOTIONS.map((e) => (
                <button key={e} type="button" className="chip mood" style={{ ["--mood" as string]: EMOTION_STYLES[e].dot }}
                  aria-pressed={mood === e} onClick={() => setMood(mood === e ? null : e)}>
                  <EmotionDot emotion={e} /> {EMOTION_STYLES[e].label}
                </button>
              ))}
            </div>
          </div>
          <div className="relative isolate min-h-0 flex-1 border-y border-line" aria-busy={field.loading}>
            <FieldMap
              points={points}
              selectedKey={(desktop && hoverKey) || selectedKey}
              theme={theme}
              view={isHome ? urlView ?? initialView : null}
              fitBounds={FIT}
              boundary={KAIST_FIELD.boundary.coordinates[0]}
              focusKey={desktop && !isHome ? selectedKey : null}
              resetSignal={reset}
              onSelect={(key) => {
                log("place_opened", { from: "map" });
                router.push(`/explore/places/${encodeURIComponent(key)}${mood ? `?mood=${mood}` : ""}`, { scroll: true });
              }}
              onView={onView}
              onTilesFailed={setTilesFailed}
            />
            <div className="pointer-events-none absolute left-3 top-3 z-[700] grid gap-1" aria-live="polite">
              <span className="map-caption mono">
                {mood
                  ? `${emotionLabel(mood).toUpperCase()} · ${matchedSongs} OF ${totalSongs} SONGS · ${points.length} OF ${field.places.length} PLACES`
                  : `${totalSongs} SONGS · ${field.places.length} PLACES`}
              </span>
            </div>
            {/* with a feeling selected the left caption is long; on phones drop the zoom caption to a second row */}
            <div className={`pointer-events-none absolute right-3 top-3 z-[700] map-caption mono ${mood ? "max-sm:top-12" : ""}`} aria-hidden>
              {view ? `${view.mode.toUpperCase()} · ${view.km.toFixed(1)} KM WIDE` : "MAP"}
            </div>
            {away && (
              <button type="button" className="btn absolute bottom-10 left-1/2 z-[700] -translate-x-1/2 !min-h-11 !rounded-full !px-4 !text-[13px]"
                onClick={() => setReset((n) => n + 1)}>
                <Icon name="locate" className="h-4 w-4" /> Back to KAIST
              </button>
            )}
            {field.loading && !field.drops && <div className="absolute inset-0 z-[800] grid place-items-center"><Spinner label="Loading the shared field…" /></div>}
            {field.error && (
              <div className="absolute inset-x-3 top-12 z-[800]">
                <Notice tone="error" title="Couldn't load the field">
                  {field.error} <button type="button" className="font-semibold underline" onClick={() => void field.reload()}>Try again</button>
                </Notice>
              </div>
            )}
            {tilesFailed && (
              <div className="absolute inset-x-3 bottom-10 z-[700]">
                <Notice tone="warn">Map tiles couldn&apos;t load (offline or blocked). Places and feeling zones still work.</Notice>
              </div>
            )}
            {mood && field.drops && points.length === 0 && (
              <div className="absolute inset-x-3 top-12 z-[750] rounded-2xl border border-line bg-surface p-3 text-center text-[13px]">
                No {emotionLabel(mood)} songs in the field yet. <button type="button" className="font-semibold underline" onClick={() => setMood(null)}>Show all feelings</button>
              </div>
            )}
          </div>
          <nav className="map-dock" aria-label="Field actions">
            <Link href={pickupHref} className="dock-btn dock-btn-pick" onClick={() => log("place_opened", { from: "dock_pickup" })}>
              <Icon name="plus" className="h-5 w-5" /> Pick up
            </Link>
            <Link href="/capture" className="dock-btn dock-btn-drop">
              <Icon name="wave" className="h-5 w-5" /> Drop
            </Link>
          </nav>
        </section>
        {!isHome && (
          <main id="explore-main" className="panel-col min-w-0" data-panel onMouseLeave={() => setHoverKey(null)}>
            <HoverCtx.Provider value={highlight}>{children}</HoverCtx.Provider>
          </main>
        )}
        {isHome && <div id="explore-main" className="hidden">{children}</div>}
      </div>
    </div>
  );
}

export function ExploreHeader() {
  return (
    <header className="explore-header">
      {/* same wordmark and size as the Archive header (AppShell) */}
      <Link href="/explore" className="flex min-h-11 min-w-0 items-center" aria-label="Soundscape — KAIST Shared Field map">
        <Logo />
      </Link>
      <div className="ml-auto flex items-center gap-1.5">
        <Link href="/archive" className="header-link" aria-label="Your Archive">
          <Icon name="archive" className="h-[18px] w-[18px]" /> <span className="hidden min-[420px]:inline">Archive</span>
        </Link>
        <AppearanceControl compact iconOnly />
        <Link href="/settings" aria-label="Settings and account" className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface">
          <Icon name="user" className="h-[18px] w-[18px]" />
        </Link>
      </div>
    </header>
  );
}
