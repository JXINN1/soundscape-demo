"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { autoCollections, coverProps, dedupeTracks, findAutoCollection, type AutoCollection } from "@/lib/domain/collections";
import { formatDate } from "@/lib/domain/time";
import type { Soundmark } from "@/lib/domain/types";
import { uuid } from "@/lib/repo/demoRepo";
import { RepoError } from "@/lib/repo/types";
import { copyText } from "@/lib/shareCard";
import { useApp } from "../AppProvider";
import { TrackRow } from "../drops/DropParts";
import { BackButton, Button, ButtonLink, Empty, Icon, Notice, PageIntro, Panel, SectionTitle, SongArt, Spinner } from "../ui";
import { memoryDepth } from "@/lib/mood/intensity";

export function CollectionsScreen() {
  const { data, dataLoading } = useApp();
  const router = useRouter();
  const all = useMemo(() => data?.soundmarks ?? [], [data]);
  const cols = useMemo(() => autoCollections(all), [all]);
  if (!data && dataLoading) return <div className="py-20 text-center"><Spinner /></div>;
  const byId = new Map(all.map((m) => [m.id, m]));

  return (
    <div>
      <BackButton onClick={() => router.push("/archive")} label="My archive" />
      <PageIntro eyebrow="My Soundtracks" title="Made from your memories." subtitle="Organized automatically from what you saved — your places, feelings and time. Not AI recommendations." />
      <div className="mb-2 flex flex-wrap gap-2">
        <ButtonLink href="/playlists/new"><Icon name="plus" className="h-[18px] w-[18px]" /> Build from feeling, place & time</ButtonLink>
        <ButtonLink href="/playlists/new?mode=manual" variant="secondary">Pick songs yourself</ButtonLink>
      </div>
      <p className="meta">No limits — create as many playlists as you like.</p>

      <SectionTitle>Automatic collections</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cols.map((c) => <CollectionTile key={c.id} c={c} />)}
      </div>

      <SectionTitle aside={`${data?.playlists.length ?? 0} saved`}>Saved playlists</SectionTitle>
      {!data?.playlists.length ? (
        <Empty>Save an automatic collection or build your own — it stays exactly as you saved it.</Empty>
      ) : (
        <div className="grid gap-2.5 md:grid-cols-2">
          {data.playlists.map((p) => {
            const live = p.soundmarkIds.map((id) => byId.get(id)).filter(Boolean) as Soundmark[];
            return (
              <Link key={p.id} href={`/playlists/${p.id}`} className="panel flex items-center gap-3 p-3 hover:border-[var(--accent)]">
                <SongArt {...coverProps(live)} size={64} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[15px]">{p.title}</b>
                  <span className="meta">{live.length} {live.length === 1 ? "memory" : "memories"} · {dedupeTracks(live).length} songs · {formatDate(p.createdAt)}</span>
                </span>
                <Icon name="chevron" className="h-4 w-4 text-muted" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CollectionTile({ c }: { c: AutoCollection }) {
  const n = dedupeTracks(c.memories).length;
  return (
    <Link href={`/archive/collections/${encodeURIComponent(c.id)}`} className="panel grid content-start gap-2 p-2.5 transition hover:border-[var(--accent)]">
      <SongArt emotion={c.coverEmotion} depth={c.coverDepth} size="fill" className="aspect-square" rounded="rounded-[12px]" />
      <h3 className="px-1 text-[15px]">{c.title}</h3>
      <span className="meta px-1">{n} {n === 1 ? "track" : "tracks"} · {c.rule}</span>
    </Link>
  );
}

export function AutoCollectionScreen({ id }: { id: string }) {
  const { repo, data, dataLoading, collection, refresh, log, toast, ensureSession } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(uuid());
  const all = useMemo(() => data?.soundmarks ?? [], [data]);
  const c = useMemo(() => findAutoCollection(all, id), [all, id]);

  if (!data && dataLoading) return <div className="py-20 text-center"><Spinner /></div>;
  if (!c) {
    return (
      <div>
        <BackButton onClick={() => router.push("/archive/collections")} label="My Soundtracks" />
        <Empty>This collection isn&apos;t available — it may depend on memories you no longer have.</Empty>
      </div>
    );
  }
  const tracks = dedupeTracks(c.memories);
  const unidentified = c.memories.filter((m) => !m.track).length;
  const tracklist = tracks.map((t) => `${t.track.title} — ${t.track.artist}`).join("\n");

  const save = async () => {
    if (!repo) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await ensureSession())) return;
      const r = await repo.createPlaylist({
        requestId: requestId.current, collection, title: c.title, preset: "auto",
        criteria: { emotions: [], place: null, time: null, daypart: null, keyword: null }, soundmarkIds: c.memories.map((m) => m.id),
      });
      if (r.status === "empty") return setError("Nothing to save yet.");
      log("collection_generated", { rule: c.id.split(":")[0], memories: c.memories.length, tracks: tracks.length });
      await refresh();
      router.push(`/playlists/${r.playlist.id}?created=1`);
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "The playlist wasn't saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <BackButton onClick={() => router.push("/archive/collections")} label="My Soundtracks" />
      <Panel className="flex flex-wrap items-center gap-4 p-5">
        <SongArt emotion={c.coverEmotion} depth={c.coverDepth} size={110} rounded="rounded-[14px]" />
        <div className="min-w-0 flex-1">
          <div className="eyebrow">Automatic collection</div>
          <h1 className="mt-1 text-[32px]">{c.title}</h1>
          <p className="meta">{c.rule}</p>
          <p className="mt-1 text-[14px]">{tracks.length} {tracks.length === 1 ? "song" : "songs"} · {c.memories.length} {c.memories.length === 1 ? "memory" : "memories"}</p>
        </div>
      </Panel>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy || c.memories.length === 0}>{busy ? "Saving…" : "Save as playlist"}</Button>
        <Button variant="secondary" disabled={!tracks.length} onClick={async () => toast((await copyText(tracklist)) ? "Tracklist copied" : "Couldn't copy")}>
          <Icon name="copy" className="h-4 w-4" /> Copy tracklist
        </Button>
      </div>
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      <Panel className="mt-4 p-4">
        {tracks.length === 0 ? (
          <Empty>No songs yet for this rule. {c.id === "found" ? "Pick up music from the shared field." : "Keep capturing — this fills in on its own."}</Empty>
        ) : (
          tracks.map((t, i) => (
            <TrackRow key={t.key} track={t.track} index={i} emotion={t.memories[0].emotion} depth={memoryDepth(t.memories[0])} from="auto_collection"
              fictional={t.memories[0].captureSource === "sample" && !t.memories[0].pickup}
              sub={
                <span className="meta block">
                  {t.memories.length > 1 ? `${t.memories.length} memories: ` : ""}
                  {t.memories.slice(0, 3).map((m, j) => (
                    <span key={m.id}>{j > 0 && " · "}<Link href={`/memory/${m.id}`} className="underline-offset-2 hover:underline">{formatDate(m.capturedAt)}</Link></span>
                  ))}
                </span>
              }
            />
          ))
        )}
        {unidentified > 0 && <p className="meta mt-2">{unidentified} unidentified {unidentified === 1 ? "moment is" : "moments are"} part of this collection but have no song yet.</p>}
      </Panel>
      <p className="meta mt-3">Listening links open external services or a clearly labelled search. This isn&apos;t a synchronized streaming playlist.</p>
    </div>
  );
}
