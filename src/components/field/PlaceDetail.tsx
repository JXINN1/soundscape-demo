"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { EMOTION_STYLES, emotionColor, emotionLabel } from "@/lib/domain/emotions";
import { HUBS_BY_KEY, sortPlaceEntries } from "@/lib/discovery/entries";
import { EMOTIONS } from "@/lib/domain/types";
import { useApp } from "../AppProvider";
import { TrackList } from "../tracks/TrackList";
import { BackButton, ButtonLink, cx, EmotionDot, EmotionTag, Icon, Notice, Orb, Spinner } from "../ui";
import { ChartTracks } from "./Activity";
import { parseMood, useCharts, useField } from "./FieldData";
import { goBack, useScrollMemory } from "./scrollMemory";

/** /explore/places/[placeId] — full page on mobile, the right-hand panel on desktop (same component, same URL). */
export function PlaceDetail({ routeId }: { routeId: string }) {
  const field = useField();
  const { mode } = useApp();
  const router = useRouter();
  const sp = useSearchParams();
  const mood = parseMood(sp.get("mood"));
  const place = field.placeByRoute.get(routeId) ?? null;
  const hub = HUBS_BY_KEY.get(routeId) ?? null;
  const entries = useMemo(() => sortPlaceEntries(field.entries.filter((e) => e.placeRouteId === routeId)), [field.entries, routeId]);
  const shown = mood ? entries.filter((e) => e.emotion === mood) : entries;
  const curated = shown.filter((e) => e.drop.contentSource === "curated");
  const community = shown.filter((e) => e.drop.contentSource === "community");
  const { charts } = useCharts(place ? { fieldKey: field.fieldKey, place: routeId, window: "30d" } : null);
  useScrollMemory(`place:${routeId}`, !!field.drops);

  const setMood = (m: string | null) => {
    const u = new URLSearchParams(sp.toString());
    if (m) u.set("mood", m);
    else u.delete("mood");
    router.replace(`/explore/places/${encodeURIComponent(routeId)}${u.toString() ? `?${u}` : ""}`, { scroll: false });
  };

  if (!field.drops) {
    return field.error ? <Notice tone="error" className="m-4">{field.error}</Notice> : <div className="py-16 text-center"><Spinner label="Opening this place…" /></div>;
  }
  if (!place) {
    return (
      <div className="grid gap-3 p-5">
        <BackButton onClick={() => goBack(router)} label="Map" />
        <h1 className="text-[28px]">{hub ? hub.name : "This place isn't on the field"}</h1>
        <p className="text-muted">{hub ? "No public songs here right now." : "It may have been removed, or the link is incomplete."}</p>
        <ButtonLink href="/explore">Back to the KAIST map</ButtonLink>
      </div>
    );
  }

  const total = place.mix.reduce((n, m) => n + m.count, 0);
  const pickupHref = `/explore/pickup?place=${encodeURIComponent(routeId)}${mood ? `&mood=${mood}` : ""}`;
  return (
    <article className="place-page grid grid-cols-[minmax(0,1fr)] gap-5 px-4 pb-[calc(32px+var(--player-h,0px))] pt-3 sm:px-6" aria-labelledby="place-h">
      <div className="flex items-center justify-between gap-2">
        <BackButton onClick={() => goBack(router)} label="Map" />
        <Link href={pickupHref} className="meta inline-flex min-h-11 items-center gap-1 font-semibold underline-offset-2 hover:underline">
          <Icon name="search" className="h-4 w-4" /> Search the field
        </Link>
      </div>

      <header className="flex items-start gap-4">
        <Orb emotion={place.dominant} depth={place.depth} size={64} />
        <div className="min-w-0">
          <div className="eyebrow">{hub?.collectionTitle ?? (place.drops[0].place.kind === "catalog" ? "Campus place" : "A listener's place")}</div>
          <h1 id="place-h" className="mt-1 break-words text-[26px] leading-tight sm:text-[30px]">{place.name}</h1>
          <p className="mt-1 text-[13px] text-muted">
            {hub && <>{hub.nameKo}{hub.buildingCode ? ` · ${hub.buildingCode}` : ""} · </>}
            {place.songs} {place.songs === 1 ? "song" : "songs"} · {place.drops.length} {place.drops.length === 1 ? "Drop" : "Drops"}
            {place.drops[0].place.approximate ? " · approximate location" : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {place.curated > 0 && <span className="tag-quiet">Soundscape Picks · Curated for the KAIST beta</span>}
            {place.community > 0 && <span className="tag">{place.community} from listeners</span>}
          </div>
        </div>
      </header>

      <section aria-label="Mood mix">
        <div className="mood-mix" role="img" aria-label={`Mood mix of the songs here: ${place.mix.map((m) => `${emotionLabel(m.emotion)} ${m.count}`).join(", ")}`}>
          {place.mix.map((m) => (
            <span key={m.emotion ?? "unspecified"} style={{ flexGrow: m.count, flexBasis: 0, background: emotionColor(m.emotion) }} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="eyebrow">Mood mix · songs here</span>
          <span className="mono text-[11px] text-muted">{place.mix.map((m) => `${emotionLabel(m.emotion)} ${Math.round((m.count / total) * 100)}%`).join(" · ")}</span>
        </div>
        <div className="mt-2 flex items-center gap-2"><span className="meta">Most recorded:</span> <EmotionTag emotion={place.dominant} /></div>
      </section>

      <div className="scroll-x" role="group" aria-label="Filter this place by feeling">
        <button type="button" className="chip" aria-pressed={!mood} onClick={() => setMood(null)}>All · {entries.length}</button>
        {EMOTIONS.filter((e) => entries.some((x) => x.emotion === e)).map((e) => (
          <button key={e} type="button" className="chip mood" style={{ ["--mood" as string]: EMOTION_STYLES[e].dot }} aria-pressed={mood === e} onClick={() => setMood(mood === e ? null : e)}>
            <EmotionDot emotion={e} /> {EMOTION_STYLES[e].label} · {entries.filter((x) => x.emotion === e).length}
          </button>
        ))}
      </div>
      {mood && <p className="meta -mt-3" aria-live="polite">{shown.length} of {entries.length} songs here are {emotionLabel(mood)}.</p>}

      {curated.length > 0 && (
        <section aria-labelledby="picks-h" className="grid gap-2">
          <div>
            <h2 id="picks-h" className="text-[18px]">For this spot</h2>
            <p className="meta">Soundscape Picks · curated for the KAIST beta. Editorial suggestions — not anyone&apos;s visit or a popularity ranking.</p>
          </div>
          <TrackList entries={curated} label={`Soundscape Picks at ${place.name}`} hidePlace from="place_picks" />
        </section>
      )}

      <section aria-labelledby="listeners-h" className="grid gap-2">
        <h2 id="listeners-h" className="text-[18px]">Left by listeners</h2>
        <TrackList entries={community} label={`Songs listeners left at ${place.name}`} hidePlace from="place_community"
          empty={
            <p className="empty-note">
              {mood ? `No listener Drops with ${emotionLabel(mood)} here yet.` : "No listener has left a song here yet."}{" "}
              <Link href="/capture" className="font-semibold underline">Drop one</Link> — any point inside the KAIST field can be shared.
            </p>
          } />
      </section>

      <section aria-labelledby="activity-h" className="grid gap-2">
        <h2 id="activity-h" className="text-[18px]">Activity here</h2>
        <p className="meta">Picked up by different listeners in the last 7 days.{mode === "demo" ? " Demo mode: this browser only." : ""}</p>
        {charts ? (
          <ChartTracks rows={charts.trending} list="trending" win="7d" place mood={mood} label={`Trending at ${place.name}`} from="place_trending"
            empty={<p className="empty-note">Activity is just getting started — no listener has picked up a song here this week.</p>} />
        ) : (
          <Spinner label="Loading activity…" />
        )}
        {charts && charts.mostPlayed.length > 0 && (
          <>
            <h3 className="mt-2 text-[15px]">Most played here in Soundscape</h3>
            <ChartTracks rows={charts.mostPlayed} list="played" win="30d" place mood={mood} label={`Most played at ${place.name}`} from="place_played" empty={null} />
          </>
        )}
      </section>

      <div className={cx("grid grid-cols-2 gap-2")}>
        <ButtonLink href={pickupHref} variant="secondary"><Icon name="search" className="h-4 w-4" /> More to pick up</ButtonLink>
        <ButtonLink href="/capture"><Icon name="wave" className="h-4 w-4" /> Drop here</ButtonLink>
      </div>
    </article>
  );
}
