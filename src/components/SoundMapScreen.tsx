"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { EMOTION_STYLES, NEUTRAL_STYLE } from "@/lib/domain/emotions";
import { applyMapFilter, EMPTY_MAP_FILTER, isFilterActive, type MapFilter } from "@/lib/domain/mapFilter";
import { EMOTIONS, type Soundmark } from "@/lib/domain/types";
import { useApp } from "./AppProvider";
import { EmotionChips, PlacePicker } from "./MapFilters";
import { MemoryRow, MemorySummary } from "./MemoryCard";
import { BackButton, Button, ButtonLink, cx, EmotionDot, Icon, Notice, Panel, Spinner } from "./ui";

const SoundMapView = dynamic(() => import("./map/SoundMapView"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center bg-soft"><Spinner label="Loading map…" /></div>,
});

const FILTER_KEY = "soundscape.mapFilter";

/**
 * My Places — the personal geographic Sound Map. Real saved coordinates on the standard OSM basemap.
 * Picked-up music appears at the ORIGINAL Drop's public place with a dashed marker, labelled as a Drop location
 * (never as a place the person visited).
 */
export function SoundMapScreen({ onBack }: { onBack?: () => void }) {
  const { data, dataLoading, dataError, refresh, collection, log, hasSession, theme } = useApp();
  const params = useSearchParams();
  const focusId = params.get("focus");
  const [view, setView] = useState<"map" | "list">(params.get("view") === "list" ? "list" : "map");
  const [filter, setFilter] = useState<MapFilter>(EMPTY_MAP_FILTER);
  const [showPicked, setShowPicked] = useState(true);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(focusId);
  const [clusterMembers, setClusterMembers] = useState<Soundmark[] | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(`${FILTER_KEY}.${collection}`);
      setFilter(raw ? (JSON.parse(raw) as MapFilter) : EMPTY_MAP_FILTER);
    } catch {
      setFilter(EMPTY_MAP_FILTER);
    }
  }, [collection]);
  const updateFilter = (f: MapFilter) => {
    setFilter(f);
    setSelectedId(null);
    setClusterMembers(null);
    try {
      sessionStorage.setItem(`${FILTER_KEY}.${collection}`, JSON.stringify(f));
    } catch {
      /* ignore */
    }
  };

  const all = useMemo(() => data?.soundmarks ?? [], [data]);
  // Picked-up memories get a display position at their source Drop's public place.
  const sourceIds = useMemo(() => new Set(all.filter((m) => m.pickup && m.pickup.placeLat != null && m.pickup.placeLng != null).map((m) => m.id)), [all]);
  const mapped = useMemo(
    () =>
      all
        .filter((m) => showPicked || !m.pickup)
        .map((m) => (sourceIds.has(m.id) ? { ...m, location: { lat: m.pickup!.placeLat!, lng: m.pickup!.placeLng!, accuracy: null, source: "manual_pin" as const } } : m)),
    [all, sourceIds, showPicked],
  );
  const { matched, placed, unplaced } = useMemo(() => applyMapFilter(mapped, filter), [mapped, filter]);
  const selected = selectedId ? mapped.find((m) => m.id === selectedId) ?? null : null;

  useEffect(() => {
    if (focusId && mapped.length && !matched.some((m) => m.id === focusId) && mapped.some((m) => m.id === focusId)) {
      updateFilter(EMPTY_MAP_FILTER);
      setSelectedId(focusId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, mapped]);

  const openMemory = (id: string, source: string) => {
    setSelectedId(id);
    setClusterMembers(null);
    log("memory_opened", { from: source });
    requestAnimationFrame(() => sheetRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  const fitKey = useMemo(() => `${collection}|${placed.map((m) => m.id).join(",")}`, [collection, placed]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { none: 0 };
    for (const e of EMOTIONS) c[e] = 0;
    for (const m of matched) c[m.emotion ?? "none"]++;
    return c;
  }, [matched]);

  if (dataError) {
    return (
      <div className="py-6">
        <Notice tone="error" title="Couldn't load memories">{dataError}</Notice>
        <Button variant="secondary" className="mt-3" onClick={() => void refresh()}>Try again</Button>
      </div>
    );
  }
  if (!data && dataLoading) return <div className="py-16 text-center"><Spinner label="Loading your memories…" /></div>;

  const placeDateActive = !!filter.place || !!filter.from || !!filter.to;

  return (
    <div className="grid gap-3">
      {onBack && <BackButton onClick={onBack} label="My archive" />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">My Places · only you</div>
          <h1 className="mt-2 text-[28px] sm:text-[36px]">My sound map</h1>
        </div>
        <div role="group" aria-label="View" className="flex rounded-xl border border-line bg-soft p-[3px] lg:hidden">
          {(["map", "list"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={cx("min-h-10 rounded-lg px-4 text-[13px] font-semibold capitalize", view === v ? "bg-surface text-ink shadow-sm" : "text-muted")}>{v}</button>
          ))}
        </div>
      </div>

      {!hasSession || all.length === 0 ? (
        <Panel className="grid max-w-xl gap-3 p-6">
          <h2 className="text-[24px]">Your map is empty for now.</h2>
          <p className="text-muted">Capture a song where you hear it and it appears here, in the color of how it felt.</p>
          <ButtonLink href="/capture">Capture a song</ButtonLink>
        </Panel>
      ) : (
        <>
          <EmotionChips value={filter.emotion} onChange={(emotion) => updateFilter({ ...filter, emotion })} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-expanded={showFilters} aria-controls="more-filters" onClick={() => setShowFilters((s) => !s)}
              className={cx("chip", placeDateActive && "is-active")}>
              Place &amp; date{placeDateActive ? " · on" : ""} <Icon name={showFilters ? "up" : "down"} className="h-3.5 w-3.5" />
            </button>
            <label className="chip cursor-pointer">
              <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={showPicked} onChange={(e) => setShowPicked(e.target.checked)} />
              Picked-up music
            </label>
            <p className="meta" aria-live="polite">
              <strong className="font-semibold text-ink">{matched.length}</strong> {matched.length === 1 ? "memory" : "memories"}
              {unplaced.length > 0 && (
                <>
                  {" · "}
                  <button type="button" className="font-semibold text-accent underline-offset-2 hover:underline"
                    onClick={() => { setView("list"); requestAnimationFrame(() => document.getElementById("unplaced")?.scrollIntoView({ block: "start", behavior: "smooth" })); }}>
                    {unplaced.length} unplaced
                  </button>
                </>
              )}
            </p>
            {isFilterActive(filter) && (
              <button type="button" onClick={() => updateFilter(EMPTY_MAP_FILTER)} className="ml-auto min-h-10 px-2 text-[13px] font-semibold text-accent">Clear filters</button>
            )}
          </div>

          {showFilters && (
            <Panel className="p-4">
              <div id="more-filters" className="grid gap-4 sm:grid-cols-2">
                <PlacePicker all={all} value={filter.place} onChange={(place) => updateFilter({ ...filter, place })} idPrefix="map" />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="from" className="mb-1.5 block text-[13px] font-semibold">From</label>
                    <input id="from" type="date" value={filter.from ?? ""} max={filter.to ?? undefined} onChange={(e) => updateFilter({ ...filter, from: e.target.value || null })} className="input px-2.5 text-[14px]" />
                  </div>
                  <div>
                    <label htmlFor="to" className="mb-1.5 block text-[13px] font-semibold">To</label>
                    <input id="to" type="date" value={filter.to ?? ""} min={filter.from ?? undefined} onChange={(e) => updateFilter({ ...filter, to: e.target.value || null })} className="input px-2.5 text-[14px]" />
                  </div>
                  <p className="meta col-span-2">Dates use Seoul time and include both ends.</p>
                </div>
              </div>
            </Panel>
          )}

          {matched.length === 0 && (
            <Notice tone="info" title="No memories match these filters">
              <button type="button" className="font-semibold underline" onClick={() => updateFilter(EMPTY_MAP_FILTER)}>Clear filters</button>
            </Notice>
          )}

          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-5">
            <div className={cx(view === "list" && "hidden lg:block")}>
              {tilesFailed && <Notice tone="warn" className="mb-2">Map tiles couldn&apos;t load (offline or blocked). Your memories are still listed and can be opened.</Notice>}
              <div className="relative h-[52vh] min-h-[320px] overflow-hidden rounded-[24px] border border-line shadow-[var(--shadow)] lg:h-[64vh]">
                <SoundMapView
                  soundmarks={placed}
                  sourceIds={sourceIds}
                  selectedId={selectedId}
                  focusId={focusId}
                  fitKey={fitKey}
                  onSelect={(id) => openMemory(id, "map_marker")}
                  onCluster={(members) => {
                    setClusterMembers(members);
                    setSelectedId(null);
                    requestAnimationFrame(() => sheetRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
                  }}
                  onTilesFailed={setTilesFailed}
                  theme={theme}
                />
              </div>
              <ul aria-label="Legend" className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[12px] text-muted">
                {EMOTIONS.map((e) => (
                  <li key={e} className="flex items-center gap-1.5"><EmotionDot emotion={e} size={8} />{EMOTION_STYLES[e].label} <span className="tabular-nums">{counts[e]}</span></li>
                ))}
                <li className="flex items-center gap-1.5"><EmotionDot emotion={null} size={8} />{NEUTRAL_STYLE.label} <span className="tabular-nums">{counts.none}</span></li>
                <li>· Dashed ↓ = picked up (original Drop location, not a visit) · counts are occasions, not unique songs.</li>
              </ul>
              <p className="meta mt-1 px-1">Basemap: standard OpenStreetMap tiles{" "}(desaturated in Daylight, darkened with a filter in Nighttime — the tiles themselves aren&apos;t restyled).</p>

              <div ref={sheetRef} className="scroll-mt-24">
                {selected && (
                  <Panel className="mt-3 p-4 fade-in">
                    {sourceIds.has(selected.id) && <p className="meta mb-2">Shown at the original Drop location: {selected.pickup?.placeName}.</p>}
                    <MemorySummary m={selected} from="map_sheet" />
                    <button type="button" onClick={() => setSelectedId(null)} className="mt-2 min-h-10 text-[13px] font-semibold text-muted">Close</button>
                  </Panel>
                )}
                {clusterMembers && (
                  <Panel className="mt-3 p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[17px]">{clusterMembers.length} memories here</h2>
                      <button type="button" onClick={() => setClusterMembers(null)} className="min-h-10 px-2 text-[13px] font-semibold text-muted">Close</button>
                    </div>
                    {clusterMembers.map((m) => (
                      <button key={m.id} type="button" onClick={() => openMemory(m.id, "map_cluster")} className="block w-full text-left">
                        <MemoryRow m={m} />
                      </button>
                    ))}
                  </Panel>
                )}
              </div>
            </div>

            <aside className={cx(view === "map" ? "hidden lg:block" : "block", "mt-1 lg:mt-0")} aria-label="Memories">
              <Panel className="p-4 lg:max-h-[72vh] lg:overflow-y-auto">
                <h2 className="sr-only">Memory list</h2>
                {placed.map((m) => <MemoryRow key={m.id} m={m} href={`/memory/${m.id}`} />)}
                <section id="unplaced" className="mt-5 scroll-mt-24" aria-labelledby="unplaced-h">
                  <h3 id="unplaced-h" className="text-[16px]">Unplaced memories <span className="font-normal text-muted">({unplaced.length})</span></h3>
                  <p className="meta">Saved without a location. Open one to place it on the map.</p>
                  {unplaced.map((m) => <MemoryRow key={m.id} m={m} href={`/memory/${m.id}`} />)}
                </section>
              </Panel>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
