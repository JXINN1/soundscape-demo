"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EMOTION_STYLES, emotionLabel } from "@/lib/domain/emotions";
import { formatDistance, groupByPlace, periodSince, RADIUS_STEPS, type Period } from "@/lib/domain/drops";
import { EMOTIONS, type DropKind, type Emotion, type PublicDrop } from "@/lib/domain/types";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { DropBody, dropKindLabel } from "../drops/DropParts";
import { PickupSheet, ReportSheet, ShareSheet } from "../drops/DropSheets";
import { Button, ButtonLink, cx, EmotionDot, Icon, Notice, Orb, PageIntro, Spinner } from "../ui";
import { LocationSelector } from "./LocationSelector";
import { PlaceSummary } from "./PlaceSummary";
import { SoundField } from "./SoundField";
import type { MoodPoint } from "@/lib/map/moodLayer";
import { shortLabel } from "@/lib/domain/fieldLayout";

const PREFS_KEY = "soundscape.explorePrefs";
interface Prefs {
  radius: number;
  period: Period;
  emotion: Emotion | null;
  kind: DropKind | null;
  view: ExploreView;
}
type ExploreView = "map" | "field" | "list";
const VIEWS: { id: ExploreView; label: string }[] = [
  { id: "map", label: "Map" },
  { id: "field", label: "Field" },
  { id: "list", label: "List" },
];
const DEFAULT_PREFS: Prefs = { radius: 1000, period: "week", emotion: null, kind: null, view: "map" };

const MoodMap = dynamic(() => import("./MoodMap"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center"><Spinner label="Loading map…" /></div>,
});

export function ExploreScreen() {
  const { repo, origin, setOrigin, collection, setCollection, log, mode, theme } = useApp();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [drops, setDrops] = useState<PublicDrop[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickup, setPickup] = useState<PublicDrop | null>(null);
  const [share, setShare] = useState<PublicDrop | null>(null);
  const [report, setReport] = useState<PublicDrop | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const seq = useRef(0);
  const sample = collection === "sample";

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
      if (p) setPrefs({ ...DEFAULT_PREFS, ...p, view: p.view && VIEWS.some((v) => v.id === p.view) ? p.view : DEFAULT_PREFS.view });
    } catch {
      /* defaults */
    }
  }, []);

  const update = (p: Partial<Prefs>) => {
    setPrefs((cur) => {
      const next = { ...cur, ...p };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const load = useCallback(async () => {
    if (!repo) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await repo.nearbyDrops({
        origin: sample ? "sample" : "community",
        lat: origin.lat,
        lng: origin.lng,
        radiusM: prefs.radius,
        since: periodSince(prefs.period),
        emotion: prefs.emotion,
        kind: prefs.kind,
      });
      if (id !== seq.current) return;
      setDrops(res);
    } catch (e) {
      if (id !== seq.current) return;
      setError(e instanceof RepoError ? e.message : "Couldn't load nearby Drops.");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [repo, sample, origin.lat, origin.lng, prefs.radius, prefs.period, prefs.emotion, prefs.kind]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!opened.current && repo) {
      opened.current = true;
      log("explore_opened", { origin: origin.kind, sample });
    }
  }, [repo, log, origin.kind, sample]);

  const groups = useMemo(() => groupByPlace(drops ?? []), [drops]);
  const points: MoodPoint[] = useMemo(
    () =>
      groups.map((g) => ({
        key: g.key,
        name: shortLabel(g.name),
        lat: g.lat,
        lng: g.lng,
        count: g.count,
        entries: g.drops.map((d) => ({ emotion: d.emotion, at: d.createdAt, weight: Math.max(1, d.items.length) })),
        extra: `${g.drops.length} ${g.drops.length === 1 ? "Drop" : "Drops"}${g.sample ? ", sample" : ""}`,
      })),
    [groups],
  );
  const [stage, setStage] = useState<{ mode: "far" | "mid" | "near"; km: number; center: { lat: number; lng: number }; movedM: number } | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const selected = drops?.find((d) => d.id === selectedId) ?? drops?.[0] ?? null;
  const selectedGroup = selected ? groups.find((g) => g.key === selected.place.id) ?? null : null;

  const selectDrop = (id: string, from: string) => {
    setSelectedId(id);
    log("drop_opened", { from, sample });
    if (window.matchMedia("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  };

  const total = drops?.length ?? 0;

  return (
    <div>
      <PageIntro
        eyebrow="Music / Place / Memory · 04"
        title="Every place has a soundtrack."
        subtitle="Discover the songs and moments people have left behind. Keep the ones that stay with you."
        action={
          <ButtonLink href="/capture">
            <Icon name="wave" /> Capture a song
          </ButtonLink>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.63fr)_minmax(320px,1fr)]">
        <section className="field-dark overflow-hidden rounded-[24px] border border-line bg-field text-field-ink shadow-[var(--shadow)]" aria-labelledby="field-h">
          <div className="grid gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="field-h" className="text-[24px] sm:text-[26px]">{sample ? "Sample sounds" : "Sounds around you"}</h2>
                <p className="text-[12px] text-field-muted">{sample ? "Fictional Drops for trying Soundscape" : "A world of nearby musical memories"}</p>
              </div>
              <LocationSelector />
            </div>
            <div role="group" aria-label="View" className="flex w-max gap-1 rounded-[12px] bg-soft p-1">
              {VIEWS.map((v) => (
                <button key={v.id} type="button" aria-pressed={prefs.view === v.id} onClick={() => update({ view: v.id })}
                  className={cx("mono min-h-9 rounded-[10px] px-3.5 text-[12.5px] font-medium", prefs.view === v.id ? "bg-surface text-ink" : "text-muted hover:text-ink")}>
                  {v.label}
                </button>
              ))}
            </div>
            <div className="scroll-x" role="group" aria-label="Filter by feeling">
              <button type="button" className="chip" aria-pressed={prefs.emotion === null} onClick={() => update({ emotion: null })}>
                All feelings
              </button>
              {EMOTIONS.map((e) => (
                <button key={e} type="button" className="chip mood" style={{ ["--mood" as string]: EMOTION_STYLES[e].dot }}
                  aria-pressed={prefs.emotion === e} onClick={() => update({ emotion: prefs.emotion === e ? null : e })}>
                  <EmotionDot emotion={e} /> {EMOTION_STYLES[e].label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative mt-1" aria-busy={loading}>
            {prefs.view === "list" ? (
              <ListField drops={drops ?? []} loading={loading} selectedId={selected?.id ?? null} onSelect={(id) => selectDrop(id, "list")} />
            ) : (
              <>
                {prefs.view === "map" ? (
                  <div className="relative isolate h-[540px] border-y border-line sm:h-[600px] lg:h-[640px]">
                    <MoodMap
                      points={points}
                      origin={origin}
                      radiusM={prefs.radius}
                      selectedKey={selected?.place.id ?? null}
                      onSelect={(key) => {
                        const first = groups.find((g) => g.key === key)?.drops[0];
                        if (first) selectDrop(first.id, "map_pin");
                      }}
                      theme={theme}
                      fitKey={`${origin.lat},${origin.lng},${prefs.radius}`}
                      onStage={setStage}
                      onTilesFailed={setTilesFailed}
                    />
                    <div className="pointer-events-none absolute right-3 top-3 z-[700] rounded-[10px] bg-surface/90 px-2.5 py-1.5 mono text-[10px] tracking-[0.1em] text-muted" aria-live="polite">
                      {stage ? `${stage.mode.toUpperCase()} · ${stage.km.toFixed(1)} KM WIDE` : "MAP"}
                    </div>
                    {stage && stage.movedM > Math.max(400, prefs.radius * 0.6) && (
                      <button type="button"
                        className="btn absolute bottom-10 left-1/2 z-[700] -translate-x-1/2 !min-h-10 !rounded-full !px-4 !text-[13px]"
                        onClick={() => {
                          setOrigin({ kind: "pin", name: "Map area", lat: stage.center.lat, lng: stage.center.lng });
                          log("location_changed", { kind: "map_area" });
                        }}>
                        <Icon name="pin" className="h-4 w-4" /> Explore this area
                      </button>
                    )}
                    {tilesFailed && (
                      <div className="absolute inset-x-3 bottom-10 z-[700]">
                        <Notice tone="warn">Map tiles couldn&apos;t load (offline or blocked). Places and feeling zones still work.</Notice>
                      </div>
                    )}
                  </div>
                ) : (
                  <SoundField groups={groups} radiusM={prefs.radius} originName={origin.name} selectedKey={selected?.place.id ?? null}
                    onSelect={(key) => {
                      const first = groups.find((g) => g.key === key)?.drops[0];
                      if (first) selectDrop(first.id, "field_marker");
                    }}
                    sample={sample}
                  />
                )}
                {loading && !drops && <div className="absolute inset-0 z-[800] grid place-items-center"><Spinner label="Listening for nearby sounds…" /></div>}
                {error && (
                  <div className="absolute inset-x-4 top-12 z-[800] sm:inset-x-10">
                    <Notice tone="error" title="Couldn't load the field">
                      {error} <button type="button" onClick={() => void load()} className="font-semibold underline">Try again</button>
                    </Notice>
                  </div>
                )}
                {drops && total === 0 && !error && (
                  <div className={prefs.view === "map" ? "absolute inset-x-0 top-14 z-[800] px-3" : ""}>
                    <EmptyField sample={sample} mode={mode} onWiden={() => update({ radius: 3000, period: "all", emotion: null, kind: null })}
                      onSample={() => setCollection("sample")} radius={prefs.radius} filtered={!!prefs.emotion || !!prefs.kind || prefs.period !== "all"} />
                  </div>
                )}
              </>
            )}
          </div>

          <div className="grid gap-3 px-4 pb-4 sm:px-5 sm:pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label="Distance range" className="flex flex-wrap gap-1.5">
                {RADIUS_STEPS.map((r) => (
                  <button key={r} type="button" className="chip" aria-pressed={prefs.radius === r}
                    onClick={() => {
                      update({ radius: r });
                      log("distance_filter_changed", { radiusM: r });
                    }}>
                    {formatDistance(r)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="sr-only" htmlFor="period">When</label>
                <select id="period" value={prefs.period} onChange={(e) => update({ period: e.target.value as Period })}
                  className="min-h-10 rounded-xl border border-field-line bg-field-surface px-2.5 text-[13px] text-field-ink">
                  <option value="today">Today (last 24h)</option>
                  <option value="week">Last 7 days</option>
                  <option value="all">All time</option>
                </select>
                <label className="sr-only" htmlFor="kind">Type</label>
                <select id="kind" value={prefs.kind ?? ""} onChange={(e) => update({ kind: (e.target.value || null) as DropKind | null })}
                  className="min-h-10 rounded-xl border border-field-line bg-field-surface px-2.5 text-[13px] text-field-ink">
                  <option value="">Moments & playlists</option>
                  <option value="moment">Moments</option>
                  <option value="playlist">Playlists</option>
                </select>
                <button type="button" onClick={() => void load()} aria-label="Refresh" title="Refresh"
                  className="grid h-10 w-10 place-items-center rounded-xl border border-field-line bg-field-surface text-field-ink">
                  <Icon name="refresh" className={cx("h-[18px] w-[18px]", loading && "animate-spin")} />
                </button>
              </div>
            </div>
            <p className="text-[11.5px] leading-relaxed text-field-muted" aria-live="polite">
              {loading ? "Updating… · " : ""}
              {total} visible {total === 1 ? "Drop" : "Drops"} at {groups.length} {groups.length === 1 ? "place" : "places"} ·{" "}
              {prefs.view === "map"
                ? "Zoomed out, colour zones show the most-recorded feeling in each area; zoom in for places and song counts."
                : "Each orb = the most-recorded feeling at that place · Deeper colour = more songs · Directions are arranged for readability."}
            </p>
          </div>
        </section>

        <aside ref={detailRef} className="panel scroll-mt-24 overflow-hidden" aria-label="Selected Drop">
          {selected ? (
            <div className="grid gap-5 p-5">
              {selectedGroup && <PlaceSummary group={selectedGroup} selectedId={selected.id} onSelect={(id) => selectDrop(id, "place_list")} />}
              <div className="grid gap-4 fade-in" key={selected.id}>
                <DropBody drop={selected} compactTracks compact />
                <Button block onClick={() => setPickup(selected)}>
                  Pick up this {selected.kind === "playlist" ? "playlist" : "moment"} <Icon name="arrow" className="h-4 w-4" />
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" onClick={() => setShare(selected)}><Icon name="share" className="h-4 w-4" /> Share</Button>
                  <ButtonLink variant="ghost" href={`/drop/${selected.id}`}>Open page</ButtonLink>
                </div>
                {selected.origin !== "sample" && !selected.isOwn && (
                  <button type="button" onClick={() => setReport(selected)} className="meta inline-flex items-center gap-1 justify-self-start underline-offset-2 hover:underline">
                    <Icon name="flag" className="h-3.5 w-3.5" /> Report
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid gap-3 p-6">
              <h2 className="text-[26px]">A little quiet here.</h2>
              <p className="text-muted">You can still capture a personal memory anywhere. Leave the first public Drop, or explore a different area.</p>
              <ButtonLink href="/capture">Capture a song</ButtonLink>
              <Button variant="secondary" onClick={() => update({ radius: 3000, period: "all", emotion: null, kind: null })}>Clear filters & widen</Button>
            </div>
          )}
        </aside>
      </div>

      <section className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-soft px-5 py-4">
        <div>
          <h3 className="text-[18px]">Hear something worth keeping?</h3>
          <p className="meta mt-1">Detect a song, add a feeling, and make it part of your own musical world.</p>
        </div>
        <ButtonLink href="/capture" className="w-full sm:w-auto"><Icon name="wave" className="h-[18px] w-[18px]" /> Capture a moment</ButtonLink>
      </section>

      <PickupSheet drop={pickup} open={!!pickup} onClose={() => setPickup(null)} />
      <ShareSheet drop={share} open={!!share} onClose={() => setShare(null)} />
      <ReportSheet drop={report} open={!!report} onClose={() => setReport(null)} />
    </div>
  );
}

function EmptyField({ sample, mode, onWiden, onSample, radius, filtered }: {
  sample: boolean; mode: string; onWiden: () => void; onSample: () => void; radius: number; filtered: boolean;
}) {
  return (
    <div className="absolute inset-x-3 top-14 rounded-2xl border border-field-line bg-field-surface p-4 text-center sm:inset-x-12">
      <b className="text-[15px]">Nothing nearby{filtered || radius < 3000 ? " with these filters" : " yet"}.</b>
      <p className="mt-1 text-[12.5px] text-field-muted">
        {sample
          ? "The sample field has fictional Drops around KAIST and Seongsu. Choose one of those areas."
          : mode === "demo"
            ? "In demo mode the shared field only holds Drops published in this browser."
            : "No one has left a public Drop here yet. Your own archive works anywhere."}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Link href="/capture" className="btn btn-primary btn-sm">Capture your first moment here</Link>
        {(filtered || radius < 3000) && <button type="button" className="btn btn-sm" onClick={onWiden}>Explore a wider area</button>}
        {!sample && <button type="button" className="btn btn-sm" onClick={onSample}>Browse sample Drops (fictional)</button>}
      </div>
      <p className="mt-2 text-[11px] text-field-muted">Or pick another area with the location selector above.</p>
    </div>
  );
}

function ListField({ drops, loading, selectedId, onSelect }: { drops: PublicDrop[]; loading: boolean; selectedId: string | null; onSelect: (id: string) => void }) {
  if (loading && !drops.length) return <div className="grid min-h-[320px] place-items-center"><Spinner /></div>;
  if (!drops.length) return <div className="m-4 rounded-2xl border border-dashed border-field-line p-8 text-center text-field-muted">No shared sounds match. Try another place or a wider radius.</div>;
  return (
    <ul className="grid min-h-[320px] content-start gap-1 px-4 py-2 sm:px-5" aria-label="Drops, nearest first">
      {drops.map((d) => (
        <li key={d.id}>
          <button type="button" onClick={() => onSelect(d.id)} aria-current={d.id === selectedId}
            className={cx("flex min-h-[66px] w-full items-center gap-3 rounded-xl border px-3 py-2 text-left", d.id === selectedId ? "border-[var(--accent)]" : "border-field-line bg-field-surface")}>
            <Orb emotion={d.emotion} seed={d.id} size={46} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[14px]">{d.title}</b>
              <span className="block truncate text-[12px] text-field-muted">
                {d.place.name} · {formatDistance(d.distanceM)} · {emotionLabel(d.emotion)} · {d.kind}
              </span>
            </span>
            <Icon name="chevron" className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ul>
  );
}
