"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "../AppProvider";
import { cx, ExternalIcon, Icon } from "../ui";

/**
 * ONE official Spotify Embed for the whole app, mounted only after a person chooses to listen.
 * Uses the iFrame API (https://open.spotify.com/embed/iframe-api/v1): createController → loadEntity/loadUri,
 * listening to `playback_started` and `playback_update`.
 *  - "Playing" is shown only after a matching player event (playingURI === the loaded entity).
 *  - Progress comes only from playback_update; nothing is animated with a timer.
 *  - A play start is counted only on playback_started for the loaded entity, once per selection; stale callbacks after
 *    switching tracks are ignored (generation check).
 *  - If the API can't load (blocked/offline), a plain official iframe is shown (playable, no events → no metrics), and
 *    the exact "Open in Spotify" link stays available. Audio availability depends on account, region and browser.
 */

export interface PlayerTrack {
  dropId: string;
  position: number;
  spotifyId: string;
  title: string;
  artist: string;
  placeName: string;
  spotifyUrl: string;
  /** count plays only for public field Drops */
  countable: boolean;
}

type Status = "loading" | "ready" | "playing" | "paused" | "fallback" | "error";

interface PlayerCtx {
  current: PlayerTrack | null;
  status: Status | null;
  /** real player data only (ms) */
  progress: { position: number; duration: number } | null;
  listen: (t: PlayerTrack) => void;
  close: () => void;
  isCurrent: (dropId: string, position: number) => boolean;
}

interface EmbedController {
  loadUri?: (uri: string) => void;
  loadEntity?: (uri: string) => void;
  play?: () => void;
  pause?: () => void;
  destroy: () => void;
  addListener: (event: string, cb: (e: { data?: Record<string, unknown> }) => void) => void;
}
interface IFrameAPI {
  createController: (el: HTMLElement, opts: { uri?: string; width?: string | number; height?: number }, cb: (c: EmbedController) => void) => void;
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: IFrameAPI) => void;
    __soundscapeSpotifyApi?: Promise<IFrameAPI>;
  }
}

const API_SRC = "https://open.spotify.com/embed/iframe-api/v1";
const API_TIMEOUT_MS = 8000;
export const PLAYER_HEIGHT = 152;

function loadApi(): Promise<IFrameAPI> {
  if (window.__soundscapeSpotifyApi) return window.__soundscapeSpotifyApi;
  const p = new Promise<IFrameAPI>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), API_TIMEOUT_MS);
    window.onSpotifyIframeApiReady = (api) => {
      window.clearTimeout(timer);
      resolve(api);
    };
    const s = document.createElement("script");
    s.src = API_SRC;
    s.async = true;
    s.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("blocked"));
    };
    document.body.appendChild(s);
  });
  window.__soundscapeSpotifyApi = p;
  p.catch(() => {
    window.__soundscapeSpotifyApi = undefined; // allow a later retry
  });
  return p;
}

const Ctx = createContext<PlayerCtx | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { repo, log } = useApp();
  const pathname = usePathname();
  const [current, setCurrent] = useState<PlayerTrack | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [progress, setProgress] = useState<{ position: number; duration: number } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const ctrl = useRef<EmbedController | null>(null);
  const gen = useRef(0);
  const counted = useRef<string | null>(null);
  const currentRef = useRef<PlayerTrack | null>(null);
  currentRef.current = current;

  const uriOf = (t: PlayerTrack) => `spotify:track:${t.spotifyId}`;

  const destroy = useCallback(() => {
    gen.current++;
    try {
      ctrl.current?.destroy();
    } catch {
      /* already gone */
    }
    ctrl.current = null;
  }, []);

  const close = useCallback(() => {
    destroy();
    setCurrent(null);
    setStatus(null);
    setProgress(null);
  }, [destroy]);

  const listen = useCallback(
    (t: PlayerTrack) => {
      const g = ++gen.current;
      counted.current = null;
      setCurrent(t);
      setProgress(null);
      setStatus("loading");
      log("player_opened", { source: t.countable ? "field" : "archive" });
      const uri = uriOf(t);
      if (ctrl.current) {
        // switch the one existing controller (no second iframe)
        if (ctrl.current.loadEntity) ctrl.current.loadEntity(uri);
        else ctrl.current.loadUri?.(uri);
        setStatus("ready");
        return;
      }
      loadApi()
        .then((api) => {
          if (g !== gen.current || !host.current) return;
          const el = document.createElement("div");
          host.current.replaceChildren(el);
          api.createController(el, { uri, width: "100%", height: PLAYER_HEIGHT }, (c) => {
            if (g !== gen.current) {
              c.destroy();
              return;
            }
            ctrl.current = c;
            c.addListener("ready", () => {
              if (g === gen.current) setStatus((s) => (s === "loading" ? "ready" : s));
            });
            c.addListener("playback_started", (e) => {
              const cur = currentRef.current;
              const playing = String(e.data?.playingURI ?? "");
              if (!cur || playing !== uriOf(cur)) return; // stale event from a previous selection
              setStatus("playing");
              const key = `${cur.dropId}:${cur.position}:${gen.current}`;
              if (cur.countable && counted.current !== key && repo) {
                counted.current = key;
                void repo.recordActivity({ kind: "play_start", dropId: cur.dropId, position: cur.position });
              }
            });
            c.addListener("playback_update", (e) => {
              const cur = currentRef.current;
              const d = e.data ?? {};
              if (!cur || String(d.playingURI ?? "") !== uriOf(cur)) return;
              const duration = Number(d.duration);
              const position = Number(d.position);
              if (Number.isFinite(duration) && duration > 0 && Number.isFinite(position)) setProgress({ position, duration });
              if (d.isPaused === true) setStatus((s) => (s === "playing" ? "paused" : s));
              else if (d.isPaused === false && d.isBuffering !== true) setStatus("playing");
            });
          });
        })
        .catch(() => {
          if (g !== gen.current) return;
          setStatus("fallback"); // plain official iframe: playable, but no events → no play metrics
        });
    },
    [repo, log],
  );

  // Capture listens to music around the person: stop our player there. Elsewhere it keeps playing across pages.
  useEffect(() => {
    if (pathname?.startsWith("/capture")) close();
  }, [pathname, close]);

  // Reserve space so sticky actions / the map dock never sit under the player.
  useEffect(() => {
    const el = document.documentElement;
    if (current) el.style.setProperty("--player-h", `${PLAYER_HEIGHT + 62}px`);
    else el.style.removeProperty("--player-h");
  }, [current]);

  useEffect(() => () => destroy(), [destroy]);

  const isCurrent = useCallback((dropId: string, position: number) => !!current && current.dropId === dropId && current.position === position, [current]);
  const value = useMemo(() => ({ current, status, progress, listen, close, isCurrent }), [current, status, progress, listen, close, isCurrent]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        className={cx("player-dock fixed inset-x-0 bottom-0 z-[1150] border-t border-line bg-surface/98 pb-[var(--safe-bottom)] backdrop-blur", !current && "hidden")}
        role="region"
        aria-label="Listening"
      >
        <div className="mx-auto grid max-w-[720px] gap-1.5 px-3 pt-2 sm:px-4">
          <div className="flex min-h-10 items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px]">
                <b className="font-semibold">{current?.title}</b> <span className="text-muted">· {current?.artist}</span>
              </div>
              <div className="mono truncate text-[10.5px] uppercase tracking-[0.08em] text-muted" aria-live="polite">
                {status === "loading" && "Loading the Spotify player…"}
                {status === "ready" && "Ready — press play in the player"}
                {status === "playing" && `Playing in Soundscape${progress ? ` · ${fmt(progress.position)} / ${fmt(progress.duration)}` : ""}`}
                {status === "paused" && `Paused${progress ? ` · ${fmt(progress.position)} / ${fmt(progress.duration)}` : ""}`}
                {status === "fallback" && "Limited player · no playback events"}
              </div>
            </div>
            {current && (
              <a href={current.spotifyUrl} target="_blank" rel="noopener noreferrer"
                onClick={() => current.countable && repo && void repo.recordActivity({ kind: "external_open", dropId: current.dropId, position: current.position })}
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2 text-[12px] font-semibold text-accent" aria-label={`Open ${current.title} in Spotify`}>
                Spotify <ExternalIcon />
              </a>
            )}
            <button type="button" onClick={close} aria-label="Close player" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line">
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
          <div style={{ minHeight: PLAYER_HEIGHT }} className="min-w-[280px] overflow-hidden rounded-[12px]">
            <div ref={host} className={cx(status === "fallback" && "hidden")} />
            {status === "fallback" && current && (
              <iframe
                title={`Spotify player: ${current.title} by ${current.artist}`}
                src={`https://open.spotify.com/embed/track/${encodeURIComponent(current.spotifyId)}`}
                width="100%"
                height={PLAYER_HEIGHT}
                loading="lazy"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                style={{ border: 0, borderRadius: 12 }}
              />
            )}
          </div>
        </div>
      </div>
    </Ctx.Provider>
  );
}

function fmt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function usePlayer(): PlayerCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePlayer outside PlayerProvider");
  return v;
}
