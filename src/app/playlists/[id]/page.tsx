"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { AppShell, Ready } from "@/components/AppShell";
import { useApp } from "@/components/AppProvider";
import { ListenLinks } from "@/components/ListenLinks";
import { placeText } from "@/components/MemoryCard";
import { BackButton, Button, EmotionTag, Icon, Notice, Panel, SongArt, Spinner } from "@/components/ui";
import { coverProps, dedupeTracks } from "@/lib/domain/collections";
import { memoryTitle } from "@/lib/domain/drops";
import { describeCriteria, hasAnyCriterion, whyIncluded } from "@/lib/domain/matching";
import { formatDate, formatDateTime } from "@/lib/domain/time";
import type { MemoryPlaylist, Soundmark } from "@/lib/domain/types";
import { RepoError } from "@/lib/repo/types";
import { copyText } from "@/lib/shareCard";
import { memoryDepth } from "@/lib/mood/intensity";

export default function PlaylistPage() {
  return (
    <AppShell>
      <Ready>
        <Suspense fallback={<div className="py-16 text-center"><Spinner /></div>}>
          <PlaylistDetail />
        </Suspense>
      </Ready>
    </AppShell>
  );
}

function PlaylistDetail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { repo, collection, refresh, toast } = useApp();
  const [state, setState] = useState<{ p: MemoryPlaylist; members: Soundmark[] } | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [order, setOrder] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  // Reopening reads the stored playlist and its references — it never regenerates.
  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    (async () => {
      try {
        const cols = collection === "personal" ? (["personal", "sample"] as const) : (["sample", "personal"] as const);
        for (const c of cols) {
          const pls = await repo.listPlaylists(c);
          const p = pls.find((x) => x.id === id);
          if (p) {
            const members = await repo.listSoundmarks(c);
            if (!cancelled) setState({ p, members });
            return;
          }
        }
        if (!cancelled) setState(null);
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Could not load this playlist.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repo, id, collection]);

  const byId = useMemo(() => new Map((state?.members ?? []).map((m) => [m.id, m])), [state]);

  if (err) return <Notice tone="error" className="mt-6">{err}</Notice>;
  if (state === undefined) return <div className="py-16 text-center"><Spinner label="Loading playlist…" /></div>;
  if (state === null) {
    return (
      <div className="py-8">
        <Notice tone="info" title="Playlist not found">It may have been deleted.</Notice>
        <Link href="/archive/collections" className="mt-4 inline-block font-semibold text-accent">Back to My Soundtracks</Link>
      </div>
    );
  }

  const { p } = state;
  const ids = editing ? order : p.soundmarkIds;
  const items = ids.map((sid) => byId.get(sid)).filter(Boolean) as Soundmark[];
  const removed = p.soundmarkIds.length - p.soundmarkIds.filter((sid) => byId.has(sid)).length;
  const songs = dedupeTracks(items);
  const showWhy = hasAnyCriterion(p.criteria);

  const startEdit = () => {
    setTitle(p.title);
    setOrder(p.soundmarkIds.filter((sid) => byId.has(sid)));
    setEditing(true);
  };
  const move = (i: number, d: -1 | 1) => setOrder((o) => {
    const n = [...o];
    const j = i + d;
    if (j < 0 || j >= n.length) return o;
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });
  const saveEdit = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      const next = await repo.updatePlaylist(p.id, title, order);
      setState({ ...state, p: next });
      setEditing(false);
      await refresh();
      toast("Playlist updated");
    } catch (e) {
      toast(e instanceof RepoError ? e.message : "The playlist wasn't updated.");
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      await repo.deletePlaylist(p.id);
      await refresh();
      router.replace("/archive/collections");
    } catch (e) {
      setErr(e instanceof RepoError ? e.message : "The playlist was not deleted.");
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-3xl gap-4 pb-10">
      <BackButton onClick={() => router.push("/archive/collections")} label="My Soundtracks" />
      {params.get("created") === "1" && <Notice tone="ok">Playlist saved.</Notice>}
      <Panel className="grid gap-3 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <SongArt {...coverProps(items)} size={104} rounded="rounded-[14px]" />
          <div className="min-w-0 flex-1">
            <div className="eyebrow">Saved playlist{p.tier === "premium_demo" ? " · made during the earlier Premium test" : ""}{p.collection === "sample" ? " · sample" : ""}</div>
            {editing ? (
              <input className="input mt-1 text-[20px] font-semibold" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} aria-label="Playlist title" />
            ) : (
              <h1 className="mt-1 break-words text-[32px]">{p.title}</h1>
            )}
            <p className="meta">{items.length} {items.length === 1 ? "memory" : "memories"} · {songs.length} {songs.length === 1 ? "song" : "songs"} · created {formatDate(p.createdAt)}</p>
          </div>
        </div>
        {showWhy && <ul className="flex flex-wrap gap-1.5">{describeCriteria(p.criteria).map((d) => <li key={d} className="tag">{d}</li>)}</ul>}
        <div className="flex flex-wrap gap-2">
          {editing ? (
            <>
              <Button onClick={saveEdit} disabled={busy || order.length === 0}>{busy ? "Saving…" : "Save changes"}</Button>
              <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={startEdit}><Icon name="edit" className="h-4 w-4" /> Edit, reorder or remove</Button>
              <Button variant="secondary" disabled={!songs.length}
                onClick={async () => toast((await copyText(songs.map((s) => `${s.track.title} — ${s.track.artist}`).join("\n"))) ? "Tracklist copied" : "Couldn't copy")}>
                <Icon name="copy" className="h-4 w-4" /> Copy tracklist
              </Button>
            </>
          )}
        </div>
      </Panel>
      {removed > 0 && !editing && <Notice tone="info">{removed === 1 ? "1 memory" : `${removed} memories`} in this playlist {removed === 1 ? "was" : "were"} deleted and {removed === 1 ? "is" : "are"} no longer shown.</Notice>}

      <ol className="grid gap-2.5">
        {items.map((m, i) => (
          <li key={m.id} className="panel flex gap-3 p-3.5">
            <span className="w-5 shrink-0 pt-1 text-center text-[13px] tabular-nums text-muted">{i + 1}</span>
            <SongArt track={m.track} seed={m.id} emotion={m.emotion} depth={memoryDepth(m)} size={52} />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/memory/${m.id}?from=playlist`} className="min-w-0">
                  <b className="block truncate text-[15px]">{m.track?.title ?? memoryTitle(m)}</b>
                  <span className="meta block truncate">{m.track?.artist ?? "Song not identified yet"}</span>
                </Link>
                <EmotionTag emotion={m.emotion} />
              </div>
              <span className="meta mt-1 block">{placeText(m)} · {formatDateTime(m.capturedAt)}</span>
              {m.note && <span className="mt-1 block text-[13px] leading-snug">“{m.note}”</span>}
              {showWhy && whyIncluded(m, p.criteria).length > 0 && <span className="mt-1 block text-[12px] text-accent">Included because: {whyIncluded(m, p.criteria).join(" · ")}</span>}
              {!editing && <div className="mt-2"><ListenLinks track={m.track} fictional={m.captureSource === "sample" && !m.pickup} from="playlist" compact /></div>}
              {editing && (
                <div className="mt-2 flex gap-1.5">
                  <Button small variant="secondary" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${m.track?.title ?? "memory"} up`}><Icon name="up" className="h-4 w-4" /></Button>
                  <Button small variant="secondary" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={`Move ${m.track?.title ?? "memory"} down`}><Icon name="down" className="h-4 w-4" /></Button>
                  <Button small variant="ghost" onClick={() => setOrder((o) => o.filter((x) => x !== m.id))}>Remove</Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {editing && order.length === 0 && <Notice tone="warn">A playlist needs at least one memory.</Notice>}

      {!editing && (
        <div>
          {!confirm ? (
            <button type="button" onClick={() => setConfirm(true)} className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold text-danger">
              <Icon name="trash" className="h-4 w-4" /> Delete playlist
            </button>
          ) : (
            <Panel className="grid gap-2 p-4">
              <p className="font-semibold">Delete this playlist?</p>
              <p className="meta">Your memories stay.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirm(false)} disabled={busy}>Keep</Button>
                <Button variant="danger" onClick={del} disabled={busy}>Delete</Button>
              </div>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
