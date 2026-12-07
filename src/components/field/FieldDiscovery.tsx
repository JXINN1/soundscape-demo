"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { EMOTION_STYLES, emotionLabel } from "@/lib/domain/emotions";
import { CHART_WINDOWS, type ChartWindow } from "@/lib/discovery/rankings";
import { searchEntries } from "@/lib/discovery/search";
import { shortLabel } from "@/lib/domain/fieldLayout";
import { EMOTIONS } from "@/lib/domain/types";
import { useApp } from "../AppProvider";
import { TrackList } from "../tracks/TrackList";
import { BackButton, EmotionDot, Icon, Notice, Spinner } from "../ui";
import { ChartTracks, FeelingBars, LISTS, ListTabs, type ListId } from "./Activity";
import { TopContributorsCard } from "./ContributorBoard";
import { parseMood, useCharts, useField } from "./FieldData";
import { goBack, useScrollMemory } from "./scrollMemory";
import { useHighlightPlace } from "./ExploreLayout";

const DEBOUNCE_MS = 220;
const isList = (v: string | null): v is ListId => LISTS.some((l) => l.id === v);
const isWin = (v: string | null): v is ChartWindow => v === "7d" || v === "30d" || v === "all";

/**
 * /explore/pickup — search registered public field content + themed lists. All state (q, mood, place, list,
 * window) lives in the URL, so refresh, Back and shared links reproduce the same view.
 */
export function FieldDiscovery() {
  const field = useField();
  const { mode, log } = useApp();
  const router = useRouter();
  const pathname = usePathname() ?? "/explore/pickup";
  const sp = useSearchParams();
  const qUrl = sp.get("q") ?? "";
  const mood = parseMood(sp.get("mood"));
  const placeKey = sp.get("place");
  const list: ListId = isList(sp.get("list")) ? (sp.get("list") as ListId) : "picks";
  const win: ChartWindow = isWin(sp.get("win")) ? (sp.get("win") as ChartWindow) : "30d";
  const [q, setQ] = useState(qUrl);
  const inputRef = useRef<HTMLInputElement>(null);
  const highlight = useHighlightPlace();
  const place = placeKey ? field.placeByRoute.get(placeKey) ?? null : null;
  useScrollMemory(`pickup:${sp.toString()}`, !!field.drops);

  // keep the box in sync with Back/Forward
  useEffect(() => setQ(qUrl), [qUrl]);
  // the old inline "Contributors" list moved to its own page
  useEffect(() => {
    if (sp.get("list") === "contributors") router.replace("/explore/contributors");
  }, [sp, router]);

  const push = (patch: Record<string, string | null>) => {
    const u = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) u.set(k, v);
      else u.delete(k);
    }
    router.replace(`${pathname}${u.toString() ? `?${u}` : ""}`, { scroll: false });
  };

  // debounced URL update; the input itself never waits for the network (search is local over registered content)
  useEffect(() => {
    if (q === qUrl) return;
    const t = window.setTimeout(() => {
      push({ q: q.trim() ? q : null });
      if (q.trim()) log("field_search", { length: q.trim().length, scoped: !!placeKey || !!mood });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const scoped = useMemo(
    () => field.entries.filter((e) => (!placeKey || e.placeRouteId === placeKey) && (!mood || e.emotion === mood)),
    [field.entries, placeKey, mood],
  );
  const hits = useMemo(() => (qUrl.trim() ? searchEntries(scoped, qUrl) : []), [scoped, qUrl]);
  const picks = useMemo(() => {
    const order = new Map(field.places.map((p, i) => [p.routeId, i]));
    const cur = scoped.filter((e) => e.drop.contentSource === "curated");
    return [...cur].sort((a, b) =>
      (order.get(a.placeRouteId) ?? 99) - (order.get(b.placeRouteId) ?? 99) || (a.drop.editorialOrder ?? 99) - (b.drop.editorialOrder ?? 99) || a.key.localeCompare(b.key));
  }, [scoped, field.places]);
  const needCharts = !qUrl.trim() && list !== "picks";
  const { charts, error: chartError } = useCharts(needCharts ? { fieldKey: field.fieldKey, place: placeKey, window: list === "trending" ? "7d" : list === "picked" ? "all" : win } : null);
  const def = LISTS.find((l) => l.id === list)!;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-4 pb-[calc(32px+var(--player-h,0px))] pt-3 sm:px-6">
      <div className="flex items-center justify-between gap-2">
        <BackButton onClick={() => goBack(router)} label="Map" />
        {mode === "demo" && <span className="mono text-[10.5px] uppercase tracking-[0.08em] text-muted">Demo · this browser</span>}
      </div>
      <header>
        <h1 className="text-[28px] leading-tight">Pick up</h1>
        <p className="meta mt-1">Songs registered in the KAIST Shared Field — search them, browse lists, save the ones you want to your Archive.</p>
      </header>

      <form role="search" onSubmit={(e) => { e.preventDefault(); push({ q: q.trim() || null }); }} className="relative">
        <label htmlFor="field-q" className="sr-only">Search songs, artists, places, public notes and moods</label>
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted" />
        <input
          id="field-q" ref={inputRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" enterKeyHint="search"
          placeholder="Song, artist, place, mood… (e.g. 밤편지, Duck Pond, nostalgic)"
          className="input !min-h-12 !pl-10 !pr-11"
        />
        {q && (
          <button type="button" onClick={() => { setQ(""); push({ q: null }); inputRef.current?.focus(); }}
            className="absolute right-1.5 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-lg" aria-label="Clear search">
            <Icon name="close" className="h-4 w-4" />
          </button>
        )}
      </form>

      <div className="grid gap-2">
        <div className="scroll-x" role="group" aria-label="Filter by feeling">
          <button type="button" className="chip" aria-pressed={!mood} onClick={() => push({ mood: null })}>All feelings</button>
          {EMOTIONS.map((e) => (
            <button key={e} type="button" className="chip mood" style={{ ["--mood" as string]: EMOTION_STYLES[e].dot }} aria-pressed={mood === e}
              onClick={() => push({ mood: mood === e ? null : e })}>
              <EmotionDot emotion={e} /> {EMOTION_STYLES[e].label}
            </button>
          ))}
        </div>
        {placeKey && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="meta">Place:</span>
            <button type="button" className="chip" aria-pressed onClick={() => push({ place: null })} aria-label={`Remove place filter ${place?.name ?? placeKey}`}>
              {place ? shortLabel(place.name) : placeKey} <Icon name="close" className="h-3.5 w-3.5" />
            </button>
            {place && <Link href={`/explore/places/${encodeURIComponent(placeKey)}`} className="meta underline">Open place</Link>}
          </div>
        )}
      </div>

      {!field.drops ? (
        field.error ? <Notice tone="error">{field.error} <button type="button" className="underline" onClick={() => void field.reload()}>Try again</button></Notice> : <Spinner label="Loading the field…" />
      ) : qUrl.trim() ? (
        <section aria-labelledby="results-h" className="grid gap-2">
          <h2 id="results-h" className="text-[17px]" aria-live="polite">
            {hits.length} {hits.length === 1 ? "result" : "results"} for “{qUrl.trim()}”{place ? ` at ${shortLabel(place.name)}` : ""}{mood ? ` · ${emotionLabel(mood)}` : ""}
          </h2>
          <TrackList entries={hits.map((h) => h.entry)} label="Search results" from="search" onFocusPlace={highlight}
            excerpt={(e) => hits.find((h) => h.entry.key === e.key)?.excerpt ?? null}
            empty={
              <div className="empty-note grid gap-2">
                <p>No registered song, place, public note or mood matches “{qUrl.trim()}”{placeKey || mood ? " with these filters" : ""}. Search covers only what&apos;s been shared in the KAIST field — not all of Spotify.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-sm" onClick={() => { setQ(""); push({ q: null }); }}>Clear search</button>
                  {(placeKey || mood) && <button type="button" className="btn btn-sm" onClick={() => push({ place: null, mood: null })}>Clear filters</button>}
                </div>
              </div>
            } />
        </section>
      ) : (
        <section aria-labelledby="list-h" className="grid gap-3">
          <TopContributorsCard />
          <ListTabs value={list} onChange={(l) => push({ list: l === "picks" ? null : l })} />
          <div>
            <h2 id="list-h" className="text-[18px]">{def.label}{place ? ` · ${shortLabel(place.name)}` : ""}</h2>
            <p className="meta mt-0.5">{def.definition}{mode === "demo" && list !== "picks" ? " Demo mode: only this browser's activity." : ""}</p>
          </div>
          {def.windowed && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Time window">
              {CHART_WINDOWS.map((w) => (
                <button key={w.id} type="button" className="chip" aria-pressed={win === w.id} onClick={() => push({ win: w.id === "30d" ? null : w.id })}>{w.label}</button>
              ))}
            </div>
          )}
          {list === "picks" ? (
            <TrackList entries={picks} label="Soundscape Picks" from="picks" onFocusPlace={highlight}
              empty={<p className="empty-note">No Soundscape Picks match these filters. <button type="button" className="underline" onClick={() => push({ mood: null, place: null })}>Clear filters</button></p>} />
          ) : chartError ? (
            <Notice tone="error">{chartError}</Notice>
          ) : !charts ? (
            <Spinner label="Loading activity…" />
          ) : list === "feeling" ? (
            <FeelingBars stat={charts.topFeeling} win={win} />
          ) : (
            <ChartTracks
              rows={list === "trending" ? charts.trending : list === "picked" ? charts.mostPickedUp : list === "dropped" ? charts.mostDropped : list === "played" ? charts.mostPlayed : charts.mostOpened}
              list={list} win={list === "trending" ? "7d" : list === "picked" ? "all" : win} place={!!placeKey} mood={mood} label={def.label} from={`chart_${list}`}
              empty={
                <div className="grid gap-3">
                  <p className="empty-note">Activity is just getting started — nothing qualifies for this list yet. Nothing here is ranked until real listeners act.</p>
                  {picks.length > 0 && (
                    <>
                      <h3 className="text-[15px]">Meanwhile · Soundscape Picks</h3>
                      <TrackList entries={picks.slice(0, 8)} label="Soundscape Picks" from="picks_fallback" />
                    </>
                  )}
                </div>
              }
            />
          )}
        </section>
      )}
    </div>
  );
}
