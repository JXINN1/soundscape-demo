"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { memoryTitle } from "@/lib/domain/drops";
import {
  buildTitle, describeCriteria, emptyCriteria, hasAnyCriterion, monthsWithMemories, relaxSuggestions, selectMatches, whyIncluded,
} from "@/lib/domain/matching";
import { DAYPARTS, formatDate, monthLabel } from "@/lib/domain/time";
import type { Daypart, PlaylistCriteria } from "@/lib/domain/types";
import { uuid } from "@/lib/repo/demoRepo";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "./AppProvider";
import { PlacePicker } from "./MapFilters";
import { MemoryRow } from "./MemoryCard";
import { BackButton, Button, ButtonLink, cx, EmotionPicker, Icon, Notice, PageIntro, Panel, SongArt, Spinner } from "./ui";
import { memoryDepth } from "@/lib/mood/intensity";

/**
 * Personalized playlist builder — free and unlimited.
 *  - "By feeling, place & time": deterministic matching over the person's own memories (AND across dimensions,
 *    OR within feelings, literal note keyword). Never broadens criteria to fill a result.
 *  - "Pick songs yourself": manual selection and order.
 */
export function PlaylistBuilder() {
  const { repo, data, dataLoading, collection, refresh, log, ensureSession } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"criteria" | "manual">(params.get("mode") === "manual" ? "manual" : "criteria");
  const [criteria, setCriteria] = useState<PlaylistCriteria>(emptyCriteria());
  const [customTitle, setCustomTitle] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef<{ key: string; hash: string } | null>(null);

  const all = useMemo(() => data?.soundmarks ?? [], [data]);
  const months = useMemo(() => monthsWithMemories(all), [all]);
  const matches = useMemo(() => (mode === "criteria" ? selectMatches(all, criteria) : picked.map((id) => all.find((m) => m.id === id)!).filter(Boolean)), [all, criteria, mode, picked]);
  const autoTitle = mode === "criteria" ? buildTitle(criteria, "custom") : "My playlist";
  const title = customTitle.trim() || autoTitle;
  const songs = new Set(matches.filter((m) => m.track).map((m) => `${m.track!.title.toLowerCase()}|${m.track!.artist.toLowerCase()}`)).size;
  const invalid = mode === "criteria" && !hasAnyCriterion(criteria) ? "Choose at least one feeling, place, time or keyword." : null;

  const create = async () => {
    if (!repo || busy || invalid || matches.length === 0) return;
    // One idempotency key per intentional creation; a retry of the same request reuses it.
    const hash = JSON.stringify({ mode, criteria, title, ids: matches.map((m) => m.id), collection });
    if (!keyRef.current || keyRef.current.hash !== hash) keyRef.current = { key: uuid(), hash };
    setBusy(true);
    setError(null);
    try {
      if (!(await ensureSession())) return;
      const r = await repo.createPlaylist({
        requestId: keyRef.current.key, collection, title, preset: mode === "manual" ? "manual" : "custom",
        criteria: mode === "manual" ? emptyCriteria() : criteria, soundmarkIds: matches.map((m) => m.id),
      });
      if (r.status === "empty") return setError("No memories match, so nothing was created.");
      if (r.status === "created") log("playlist_created", { mode, memories: r.playlist.soundmarkIds.length, songs, dims: describeCriteria(criteria).length, withKeyword: !!criteria.keyword });
      await refresh();
      router.push(`/playlists/${r.playlist.id}${r.status === "created" ? "?created=1" : ""}`);
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "The playlist was not created. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!data && dataLoading) return <div className="py-16 text-center"><Spinner label="Loading your memories…" /></div>;
  if (all.length === 0) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageIntro title="Create a playlist" />
        <Panel className="grid gap-3 p-6 text-center">
          <p className="text-muted">Playlists are built only from memories you&apos;ve saved. Save your first song to begin.</p>
          <ButtonLink href="/capture">Capture a song</ButtonLink>
        </Panel>
      </div>
    );
  }

  const suggestions = mode === "criteria" && matches.length === 0 && !invalid ? relaxSuggestions(all, criteria) : [];

  return (
    <div className="mx-auto max-w-3xl pb-10">
      <BackButton onClick={() => router.push("/archive/collections")} label="My Soundtracks" />
      <PageIntro eyebrow="Personalized playlist · free" title="Create your soundtrack." subtitle="Only your own memories are used. Nothing is added that you didn't save." />

      <div role="tablist" aria-label="How to build" className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-soft p-1">
        {(["criteria", "manual"] as const).map((k) => (
          <button key={k} role="tab" type="button" aria-selected={mode === k} onClick={() => setMode(k)}
            className={cx("min-h-11 rounded-lg text-[14px] font-semibold", mode === k ? "bg-surface text-ink shadow-sm" : "text-muted")}>
            {k === "criteria" ? "By feeling, place & time" : "Pick songs yourself"}
          </button>
        ))}
      </div>

      {mode === "criteria" ? (
        <Panel className="mt-4 grid gap-6 p-5">
          <Step n={1} title="Feelings" hint="Any of the selected feelings. Leave empty for any, including untagged memories.">
            <EmotionPicker multi values={criteria.emotions} onChangeMulti={(emotions) => setCriteria({ ...criteria, emotions })} label="Feelings" />
          </Step>
          <Step n={2} title="Place" hint="Optional.">
            <PlacePicker all={all} value={criteria.place} onChange={(place) => setCriteria({ ...criteria, place })} idPrefix="pl" />
          </Step>
          <Step n={3} title="When" hint="Optional. Dates and times use Seoul time; ranges include both days.">
            <TimeFields criteria={criteria} setCriteria={setCriteria} months={months} />
          </Step>
          <Step n={4} title="Memory keyword" hint="Optional. Matches that exact word or phrase in your notes (not case-sensitive).">
            <div className="relative">
              <input value={criteria.keyword ?? ""} maxLength={40} aria-label="Memory keyword" placeholder="e.g. rain" className="input pr-10"
                onChange={(e) => setCriteria({ ...criteria, keyword: e.target.value || null })} />
              {criteria.keyword && (
                <button type="button" aria-label="Clear keyword" onClick={() => setCriteria({ ...criteria, keyword: null })} className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center text-muted">
                  <Icon name="close" className="h-4 w-4" />
                </button>
              )}
            </div>
          </Step>
        </Panel>
      ) : (
        <Panel className="mt-4 p-4">
          <p className="meta mb-2">Tick memories in the order you want them. You can reorder later.</p>
          {all.map((m) => {
            const on = picked.includes(m.id);
            return (
              <label key={m.id} className="flex min-h-[60px] items-center gap-3 border-b border-line py-1.5 last:border-b-0">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={on} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== m.id) : [...p, m.id]))} />
                <SongArt track={m.track} seed={m.id} emotion={m.emotion} depth={memoryDepth(m)} size={42} rounded="rounded-md" />
                <span className="min-w-0 flex-1 text-[14px]">
                  <b className="block truncate">{memoryTitle(m)}</b>
                  <span className="meta">{m.track ? `${m.track.artist} · ` : ""}{formatDate(m.capturedAt)}</span>
                </span>
                {on && <span className="tag">#{picked.indexOf(m.id) + 1}</span>}
              </label>
            );
          })}
        </Panel>
      )}

      <label className="mt-4 grid gap-1.5 text-[13px] font-semibold">
        Title <span className="font-normal text-muted">(optional)</span>
        <input value={customTitle} maxLength={80} placeholder={autoTitle} onChange={(e) => setCustomTitle(e.target.value)} className="input font-normal" />
      </label>

      <section aria-live="polite" className="mt-4">
        <Panel className="bg-soft p-5">
          <p className="eyebrow">Preview</p>
          <p className="mt-1 text-[20px] font-semibold tracking-[-0.03em]">{title}</p>
          {mode === "criteria" && (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {describeCriteria(criteria).map((d) => <li key={d} className="tag">{d}</li>)}
            </ul>
          )}
          {invalid ? (
            <p className="mt-3 text-[14px] font-medium text-warn">{invalid}</p>
          ) : matches.length === 0 ? (
            <div className="mt-3">
              <p className="font-semibold">{mode === "manual" ? "Choose at least one memory." : "No memories match all of these choices."}</p>
              {suggestions.length > 0 && (
                <>
                  <p className="meta">Nothing will be created. Try relaxing one choice:</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {suggestions.map((s) => <button key={s.label} type="button" onClick={() => setCriteria(s.criteria)} className="chip">{s.label} → {s.count}</button>)}
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              <p className="mt-3 text-[15px]"><strong>{matches.length}</strong> {matches.length === 1 ? "memory" : "memories"} · {songs} {songs === 1 ? "song" : "songs"}</p>
              {matches.slice(0, 4).map((m) => (
                <div key={m.id}>
                  <MemoryRow m={m} />
                  {mode === "criteria" && <p className="meta -mt-1 mb-1 pl-[70px]">{whyIncluded(m, criteria).join(" · ")}</p>}
                </div>
              ))}
              {matches.length > 4 && <p className="meta mt-1">+ {matches.length - 4} more</p>}
            </>
          )}
        </Panel>
      </section>

      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      <Button block className="mt-4" onClick={create} disabled={busy || !!invalid || matches.length === 0}>
        {busy ? "Creating…" : "Generate my playlist"} {!busy && <Icon name="arrow" className="h-4 w-4" />}
      </Button>
      <p className="meta mt-2 text-center">Free and unlimited during the beta. Previews and empty results are never saved.</p>
    </div>
  );
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="flex items-center gap-2.5">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-soft2 text-[13px] font-semibold">{n}</span>
        <span className="text-[16px] font-semibold">{title}</span>
      </legend>
      {hint && <p className="meta mb-3 ml-[38px] mt-0.5">{hint}</p>}
      {children}
    </fieldset>
  );
}

function TimeFields({ criteria, setCriteria, months }: { criteria: PlaylistCriteria; setCriteria: (c: PlaylistCriteria) => void; months: { key: string; count: number }[] }) {
  const t = criteria.time;
  const mode = t?.kind ?? "any";
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor="time-mode" className="mb-1.5 block text-[13px] font-semibold">Date</label>
          <select id="time-mode" className="input" value={mode === "month" ? `m:${(t as { month: string }).month}` : mode}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "any") setCriteria({ ...criteria, time: null });
              else if (v === "range") {
                const latest = months[0]?.key ?? new Date().toISOString().slice(0, 7);
                setCriteria({ ...criteria, time: { kind: "range", from: `${latest}-01`, to: `${latest}-28` } });
              } else setCriteria({ ...criteria, time: { kind: "month", month: v.slice(2) } });
            }}>
            <option value="any">Any date</option>
            {months.map((m) => <option key={m.key} value={`m:${m.key}`}>{monthLabel(m.key)} ({m.count})</option>)}
            <option value="range">Custom date range…</option>
          </select>
        </div>
        <div>
          <label htmlFor="daypart" className="mb-1.5 block text-[13px] font-semibold">Time of day</label>
          <select id="daypart" className="input" value={criteria.daypart ?? "any"} onChange={(e) => setCriteria({ ...criteria, daypart: e.target.value === "any" ? null : (e.target.value as Daypart) })}>
            <option value="any">Any time</option>
            {DAYPARTS.map((d) => <option key={d.id} value={d.id}>{d.label} ({d.range})</option>)}
          </select>
        </div>
      </div>
      {t?.kind === "range" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="r-from" className="mb-1.5 block text-[13px] font-semibold">From</label>
            <input id="r-from" type="date" className="input px-2.5 text-[14px]" value={t.from} max={t.to} onChange={(e) => e.target.value && setCriteria({ ...criteria, time: { ...t, from: e.target.value } })} />
          </div>
          <div>
            <label htmlFor="r-to" className="mb-1.5 block text-[13px] font-semibold">To</label>
            <input id="r-to" type="date" className="input px-2.5 text-[14px]" value={t.to} min={t.from} onChange={(e) => e.target.value && setCriteria({ ...criteria, time: { ...t, to: e.target.value } })} />
          </div>
        </div>
      )}
    </div>
  );
}
