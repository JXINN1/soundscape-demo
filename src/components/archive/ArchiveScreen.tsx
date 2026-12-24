"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { autoCollections, dedupeTracks, recommendDrops, type Recommendation } from "@/lib/domain/collections";
import { CONTEXT_LABELS } from "@/lib/domain/drops";
import { emotionLabel } from "@/lib/domain/emotions";
import type { PublicDrop } from "@/lib/domain/types";
import { formatDate } from "@/lib/domain/time";
import { useApp } from "../AppProvider";
import { PickupSheet } from "../drops/DropSheets";
import { MemoryRow } from "../MemoryCard";
import { Button, ButtonLink, cx, Empty, Icon, Notice, PageIntro, Panel, SectionTitle, SongArt, Spinner } from "../ui";
import { MusicalWorld, type WorldKey } from "./MusicalWorld";
import { KAIST_FIELD } from "@/lib/fields/kaist";
import { dropDepth } from "@/lib/mood/intensity";
import { memoriesOfYear, WRAPPED_MIN_MEMORIES } from "@/lib/wrapped";

type Tab = "moments" | "picked" | "later" | "drops";

export function ArchiveScreen() {
  const { repo, data, dataLoading, dataError, refresh, collection, log, hasSession, mode } = useApp();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "moments");
  const [world, setWorld] = useState<WorldKey | null>(null);
  const [myDrops, setMyDrops] = useState<PublicDrop[]>([]);
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [pickup, setPickup] = useState<PublicDrop | null>(null);
  const logged = useRef(false);

  const all = useMemo(() => data?.soundmarks ?? [], [data]);
  const own = all.filter((m) => !m.pickup);
  const picked = all.filter((m) => m.pickup);
  const later = all.filter((m) => !m.track);
  const unique = useMemo(() => dedupeTracks(all).length, [all]);
  const places = new Set(all.map((m) => m.placeLabel?.trim().toLowerCase() || (m.location ? `${m.location.lat.toFixed(3)},${m.location.lng.toFixed(3)}` : null)).filter(Boolean)).size;
  const collections = useMemo(() => autoCollections(all), [all]);

  useEffect(() => {
    if (!logged.current && data && all.length > 0) {
      logged.current = true;
      log("archive_revisited", { memories: all.length, picked: picked.length });
    }
  }, [data, all.length, picked.length, log]);

  useEffect(() => {
    if (!repo || collection !== "personal") return setMyDrops([]);
    repo.myDrops().then(setMyDrops).catch(() => setMyDrops([]));
  }, [repo, collection, data]);

  // Suggestions from the KAIST Shared Field (curated + community), using simple stated rules.
  useEffect(() => {
    if (!repo || collection !== "personal") return setRecs([]);
    let live = true;
    repo
      .fieldDrops({ fieldKey: KAIST_FIELD.key, emotion: null, kind: null })
      .then((ds) => live && setRecs(recommendDrops(ds, all)))
      .catch(() => live && setRecs([]));
    return () => {
      live = false;
    };
  }, [repo, collection, all]);

  if (dataError) {
    return (
      <Notice tone="error" title="Couldn't load your archive" className="mt-4">
        {dataError} <button type="button" className="font-semibold underline" onClick={() => void refresh()}>Try again</button>
      </Notice>
    );
  }
  if (!data && dataLoading) return <div className="py-20 text-center"><Spinner label="Opening your archive…" /></div>;

  const list = tab === "moments" ? own : tab === "picked" ? picked : tab === "later" ? later : [];
  const worldItems = world ? all.filter((m) => (m.emotion ?? "none") === world) : [];

  return (
    <div>
      <PageIntro
        eyebrow={`02 / Personal archive · ${collection === "sample" ? "Sample collection" : "My memories"}`}
        title="A life in music."
        subtitle="Your songs, places and little moments — a collection only you can see."
        action={<ButtonLink href="/capture">Capture a moment</ButtonLink>}
      />

      <WrappedBanner />

      <section className="grid gap-4 rounded-[22px] border border-line bg-soft p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="eyebrow">My Soundscape</div>
            <h2 className="mt-1 text-[26px]">{all.length ? "Your world is taking shape." : "Your first moment awaits."}</h2>
          </div>
          <span className="tag tag-private"><Icon name="lock" className="h-3 w-3" /> Private</span>
        </div>
        <div className="flex flex-wrap gap-7">
          <Stat n={unique} label="Unique songs" />
          <Stat n={places} label="Places" />
          <Stat n={all.length} label="Moments & pickups" />
          {myDrops.filter((d) => d.status === "published").length > 0 && <Stat n={myDrops.filter((d) => d.status === "published").length} label="Public Drops" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/edition" className={cx(!all.length && "pointer-events-none opacity-45")}>
            <Icon name="album" className="h-[18px] w-[18px]" /> Make a Memory Album
          </ButtonLink>
          <ButtonLink href="/archive/map" variant="secondary"><Icon name="map" className="h-[18px] w-[18px]" /> My Places</ButtonLink>
          <ButtonLink href="/archive/collections" variant="secondary"><Icon name="music" className="h-[18px] w-[18px]" /> My Soundtracks</ButtonLink>
        </div>
        {mode === "live" && !hasSession && <p className="meta">You&apos;re browsing as a guest. Capture or pick up a song to start a private archive on this device.</p>}
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel as="section" className="grid content-start gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[24px]">My Musical World</h2>
            <Link href="/archive/map" className="text-[13px] font-semibold text-accent">Open My Places map →</Link>
          </div>
          <MusicalWorld memories={all} selected={world} onSelect={(k) => setWorld(world === k ? null : k)} compact />
          <p className="meta">Grouped by the feelings you recorded, independent of geography. Select a cluster to see its music.</p>
          {world && (
            <div className="fade-in">
              <div className="eyebrow mb-1">{world === "none" ? "Unspecified" : emotionLabel(world)} · {worldItems.length}</div>
              {worldItems.slice(0, 8).map((m) => <MemoryRow key={m.id} m={m} href={`/memory/${m.id}`} />)}
              {worldItems.length > 8 && <p className="meta mt-1">+{worldItems.length - 8} more — see My Soundtracks.</p>}
            </div>
          )}
        </Panel>

        <Panel as="section" className="grid content-start gap-3 p-5">
          <div role="tablist" aria-label="Archive sections" className="scroll-x">
            {([
              ["moments", `My Moments · ${own.length}`],
              ["picked", `Picked Up · ${picked.length}`],
              ["later", `To identify · ${later.length}`],
              ...(collection === "personal" ? [["drops", `My Drops · ${myDrops.length}`]] : []),
            ] as [Tab, string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={cx("chip", tab === k && "is-active")} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
          {tab === "drops" ? (
            myDrops.length === 0 ? (
              <Empty>No public Drops yet. Open a memory and choose “Drop on the shared field”.</Empty>
            ) : (
              <div>
                {myDrops.map((d) => (
                  <Link key={d.id} href={`/drop/${d.id}`} className="grid min-h-[70px] grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-2 last:border-b-0">
                    <SongArt seed={d.id} emotion={d.emotion} depth={dropDepth(d)} size={52} />
                    <span className="min-w-0">
                      <b className="block truncate text-[15px]">{d.title}</b>
                      <span className="meta">{d.place.name} · {CONTEXT_LABELS[d.context].label} · {formatDate(d.createdAt)}</span>
                    </span>
                    <span className={cx("tag", d.status === "withdrawn" && "opacity-70")}>{d.status === "published" ? "Public" : "Withdrawn"}</span>
                  </Link>
                ))}
              </div>
            )
          ) : list.length === 0 ? (
            <Empty>
              {tab === "moments" && "No memories yet. Capture a song or pick up a shared Drop."}
              {tab === "picked" && <>Nothing picked up yet. <Link className="font-semibold text-accent" href="/explore">Explore nearby Drops</Link></>}
              {tab === "later" && "Every saved moment has its song. Nice."}
            </Empty>
          ) : (
            <div>{list.map((m) => <MemoryRow key={m.id} m={m} href={`/memory/${m.id}`} />)}</div>
          )}
        </Panel>
      </div>

      <SectionTitle aside="Rule-based soundtracks from your own saved places, feelings and time.">Made from your memories.</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {collections.slice(0, 8).map((c) => {
          const n = dedupeTracks(c.memories).length;
          return (
            <Link key={c.id} href={`/archive/collections/${encodeURIComponent(c.id)}`} className="panel grid content-start gap-2 p-2.5 transition hover:border-[var(--accent)]">
              <SongArt emotion={c.coverEmotion} depth={c.coverDepth} size="fill" className="aspect-square" rounded="rounded-[12px]" />
              <h3 className="px-1 text-[15px]">{c.title}</h3>
              <span className="meta px-1">{n} {n === 1 ? "track" : "tracks"} · {c.rule}</span>
            </Link>
          );
        })}
      </div>
      <div className="mt-3"><ButtonLink href="/archive/collections" variant="secondary" small>All soundtracks & saved playlists</ButtonLink></div>

      <SectionTitle aside="From public Drops near your explore area — simple rules, no AI prediction.">A few more sounds for you.</SectionTitle>
      {recs.length === 0 ? (
        <Empty>No suggestions yet. They appear when there are public Drops near your explore area that you haven&apos;t collected.</Empty>
      ) : (
        <div className="grid gap-2.5">
          {recs.map(({ drop, reasons }) => (
            <div key={drop.id} className="flex items-center gap-3 rounded-2xl border border-line bg-soft p-3.5">
              <SongArt seed={drop.id} emotion={drop.emotion} depth={dropDepth(drop)} size={52} />
              <div className="min-w-0 flex-1">
                <b className="block truncate">{drop.title}</b>
                <p className="meta">{drop.place.name}{drop.contentSource === "curated" ? " · Soundscape Picks" : ""} · {reasons.join(" · ") || "Nearby"}</p>
              </div>
              <Button small variant="secondary" onClick={() => setPickup(drop)}>Explore</Button>
            </div>
          ))}
        </div>
      )}
      <PickupSheet drop={pickup} open={!!pickup} onClose={() => setPickup(null)} />
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div>
      <strong className="block text-[30px] font-[550] tracking-[-0.04em]">{n}</strong>
      <span className="meta">{label}</span>
    </div>
  );
}

/** Year-in-review entry: December and the first half of January, once there are enough memories from that year. */
function WrappedBanner() {
  const { data } = useApp();
  const now = new Date();
  const year = now.getMonth() === 0 && now.getDate() <= 15 ? now.getFullYear() - 1 : now.getFullYear();
  const inSeason = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 15);
  const count = memoriesOfYear(data?.soundmarks ?? [], year).length;
  if (!inSeason || count < WRAPPED_MIN_MEMORIES) return null;
  return (
    <Link href="/wrapped" className="wr-banner mb-4" aria-label={`Open your Soundscape Wrapped ${year}`}>
      <span className="wr-banner-icon" aria-hidden><Icon name="sparkle" className="h-6 w-6" /></span>
      <span className="min-w-0 flex-1">
        <b className="block text-[16px] tracking-[-0.01em]">Your {year} Wrapped is here</b>
        <span className="block text-[13px] opacity-80">{count} moments — your feelings, song of the year and listening persona. Share it as a story.</span>
      </span>
      <Icon name="chevron" className="h-5 w-5 shrink-0" />
    </Link>
  );
}
