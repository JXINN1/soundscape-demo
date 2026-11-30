"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EMOTION_STYLES } from "@/lib/domain/emotions";
import { formatDistance, groupByPlace, periodSince, RADIUS_STEPS, type Period } from "@/lib/domain/drops";
import { EMOTIONS, type DropKind, type Emotion, type PublicDrop } from "@/lib/domain/types";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { DropBody, dropKindLabel } from "../drops/DropParts";
import { PickupSheet, ReportSheet, ShareSheet } from "../drops/DropSheets";
import { Button, ButtonLink, cx, EmotionDot, Icon, Notice, PageIntro, SongArt, Spinner } from "../ui";
import { LocationSelector } from "./LocationSelector";
import { SoundField } from "./SoundField";

const PREFS_KEY = "soundscape.explorePrefs";
interface Prefs {
  radius: number;
  period: Period;
  emotion: Emotion | null;
  kind: DropKind | null;
  view: "field" | "list";
}
const DEFAULT_PREFS: Prefs = { radius: 1000, period: "week", emotion: null, kind: null, view: "field" };

export function ExploreScreen() {
  const { repo, origin, collection, setCollection, log, mode } = useApp();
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
      if (p) setPrefs({ ...DEFAULT_PREFS, ...p });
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
  const selected = drops?.find((d) => d.id === selectedId) ?? drops?.[0] ?? null;
  const samePlace = selected ? (drops ?? []).filter((d) => d.place.id === selected.place.id) : [];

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
        <section className="field-dark overflow-hidden rounded-[20px] border border-line bg-field text-field-ink shadow-[var(--shadow)]" aria-labelledby="field-h">
          <div className="grid gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="field-h" className="text-[24px] sm:text-[26px]">{sample ? "Sample sounds" : "Sounds around you"}</h2>
                <p className="text-[12px] text-field-muted">{sample ? "Fictional Drops for trying Soundscape" : "A world of nearby musical memories"}</p>
              </div>
              <LocationSelector />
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
            {prefs.view === "field" ? (
              <>
                <SoundField groups={groups} radiusM={prefs.radius} originName={origin.name} selectedKey={selected?.place.id ?? null}
                  onSelect={(key) => {
                    const first = groups.find((g) => g.key === key)?.drops[0];
                    if (first) selectDrop(first.id, "field_marker");
                  }}
                  sample={sample}
                />
                {loading && !drops && <div className="absolute inset-0 grid place-items-center"><Spinner label="Listening for nearby sounds…" /></div>}
                {error && (
                  <div className="absolute inset-x-4 top-12 sm:inset-x-10">
                    <Notice tone="error" title="Couldn't load the field">
                      {error} <button type="button" onClick={() => void load()} className="font-semibold underline">Try again</button>
                    </Notice>
                  </div>
                )}
                {drops && total === 0 && !error && (
                  <EmptyField sample={sample} mode={mode} onWiden={() => update({ radius: 3000, period: "all", emotion: null, kind: null })}
                    onSample={() => setCollection("sample")} radius={prefs.radius} filtered={!!prefs.emotion || !!prefs.kind || prefs.period !== "all"} />
                )}
              </>
            ) : (
              <ListField drops={drops ?? []} loading={loading} selectedId={selected?.id ?? null} onSelect={(id) => selectDrop(id, "list")} />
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
                <button type="button" onClick={() => update({ view: prefs.view === "field" ? "list" : "field" })}
                  aria-label={prefs.view === "field" ? "Switch to list view" : "Switch to field view"} aria-pressed={prefs.view === "list"}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-field-line bg-field-surface text-field-ink">
                  <Icon name={prefs.view === "field" ? "list" : "compass"} className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>
            <p className="text-[11.5px] leading-relaxed text-field-muted" aria-live="polite">
              {loading ? "Updating… · " : ""}
              {total} visible {total === 1 ? "Drop" : "Drops"} at {groups.length} {groups.length === 1 ? "place" : "places"} · Color = recorded feeling (mixed places show a multicolor ring) ·
              Stacked records = several Drops at one place · Directions are arranged for readability.
            </p>
          </div>
        </section>

        <aside ref={detailRef} className="panel scroll-mt-24 overflow-hidden" aria-label="Selected Drop">
          {selected ? (
            <div className="grid gap-4 p-5 fade-in" key={selected.id}>
              <DropBody drop={selected} compactTracks />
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
              {samePlace.length > 1 && (
                <div className="border-t border-line pt-3">
                  <div className="eyebrow mb-1">More from this place</div>
                  {samePlace.map((d) => (
                    <button key={d.id} type="button" onClick={() => selectDrop(d.id, "place_list")} aria-current={d.id === selected.id}
                      className="flex min-h-[64px] w-full items-center gap-3 border-b border-line py-2 text-left last:border-b-0">
                      <SongArt seed={d.id} emotion={d.emotion} size={46} className={d.id === selected.id ? "outline outline-2 outline-offset-2 outline-[var(--accent)]" : ""} />
                      <span className="min-w-0 flex-1">
                        <b className={cx("block truncate text-[14px]", d.id === selected.id && "text-accent")}>{d.title}</b>
                        <span className="meta">{dropKindLabel(d)} · {d.items.length || "no"} {d.items.length === 1 ? "song" : "songs"} · {d.emotion ? EMOTION_STYLES[d.emotion].label : "no feeling"}</span>
                      </span>
                      <Icon name="chevron" className="h-4 w-4 text-muted" />
                    </button>
                  ))}
                </div>
              )}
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
            <SongArt seed={d.id} emotion={d.emotion} size={46} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[14px]">{d.title}</b>
              <span className="block truncate text-[12px] text-field-muted">
                {d.place.name} · {formatDistance(d.distanceM)} · {d.emotion ? EMOTION_STYLES[d.emotion].label : "no feeling"} · {d.kind}
              </span>
            </span>
            <Icon name="chevron" className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ul>
  );
}
