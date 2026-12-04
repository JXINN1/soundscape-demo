"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ORIGIN_PRESETS } from "@/lib/places/catalog";
import { APPEARANCE_KEY, themeFor, type AppearancePref, type Theme } from "@/lib/appearance";
import type { AppMode, Collection, MemoryPlaylist, Soundmark } from "@/lib/domain/types";
import { localPhotos, localPhotoUrl } from "@/lib/photos/localStore";
import { DemoRepository, uuid } from "@/lib/repo/demoRepo";
import { LiveRepository, liveConfigFromEnv } from "@/lib/repo/liveRepo";
import { RepoError, type EventName, type EventProps, type Repository, type StudyAccount } from "@/lib/repo/types";

export interface AppConfig {
  testTools: boolean;
}

type Status = { kind: "ready" } | { kind: "error"; code: string; message: string };

export interface ExploreOrigin {
  kind: "preset" | "current" | "pin";
  name: string;
  lat: number;
  lng: number;
}

interface CollectionData {
  collection: Collection;
  soundmarks: Soundmark[];
  playlists: MemoryPlaylist[];
}

interface AppCtx {
  mode: AppMode;
  config: AppConfig;
  repo: Repository | null;
  status: Status;
  sessionId: string;
  collection: Collection;
  setCollection: (c: Collection) => void;
  data: CollectionData | null;
  dataLoading: boolean;
  dataError: string | null;
  /** live: false until the guest saves something (browsing never creates an account) */
  hasSession: boolean;
  refresh: () => Promise<void>;
  ensureSession: () => Promise<boolean>;
  origin: ExploreOrigin;
  setOrigin: (o: ExploreOrigin) => void;
  appearance: AppearancePref;
  theme: Theme;
  setAppearance: (p: AppearancePref) => void;
  log: (name: EventName, props?: EventProps, collectionOverride?: Collection) => void;
  toast: (msg: string) => void;
  resolvePhoto: (p: string) => Promise<string | null>;
  resolveDropPhoto: (p: string) => Promise<string | null>;
  /** the signed-in study account; undefined while checking, null when signed out */
  account: StudyAccount | null | undefined;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

const ORIGIN_KEY = "soundscape.origin";
const SESSION_KEY = "soundscape.sessionId";
/** Local preference schema. v3 = KAIST Shared Field: one personal Archive; the sample/personal switch is retired. */
const PREFS_VERSION_KEY = "soundscape.prefsVersion";
const PREFS_VERSION = "3";
/** Obsolete preference keys (not user data): the old collection switch and the radius/period Explore filters. */
const OBSOLETE_PREF_KEYS = ["soundscape.collection", "soundscape.explorePrefs"];

/**
 * Migrate stored PREFERENCES only. Memories, playlists, photos and the legacy sample collection itself are untouched
 * (they live in the repository); the sample collection simply isn't the default view any more.
 */
export function migratePrefs(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">) {
  if (storage.getItem(PREFS_VERSION_KEY) === PREFS_VERSION) return;
  for (const k of OBSOLETE_PREF_KEYS) storage.removeItem(k);
  storage.setItem(PREFS_VERSION_KEY, PREFS_VERSION);
}

export const APP_MODE: AppMode = process.env.NEXT_PUBLIC_APP_MODE === "live" ? "live" : "demo";
const DEFAULT_ORIGIN: ExploreOrigin = { kind: "preset", name: ORIGIN_PRESETS[0].name, lat: ORIGIN_PRESETS[0].lat, lng: ORIGIN_PRESETS[0].lng };

function readSessionId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id = `sess-${uuid()}`;
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return `sess-${uuid()}`;
  }
}

function createRepo(): { repo: Repository | null; status: Status } {
  if (APP_MODE === "live") {
    const cfg = liveConfigFromEnv();
    if (!cfg.configured) {
      return {
        repo: null,
        status: {
          kind: "error",
          code: "live_not_configured",
          message:
            "Live mode is selected, but NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set. Shared Drops and saving are unavailable until the study database is configured. (This is not silently replaced by demo data.)",
        },
      };
    }
    return { repo: new LiveRepository(cfg.url, cfg.key), status: { kind: "ready" } };
  }
  return {
    repo: new DemoRepository(window.localStorage, { put: localPhotos.put, delete: localPhotos.delete, url: localPhotoUrl }),
    status: { kind: "ready" },
  };
}

export function AppProvider({ config, children }: { config: AppConfig; children: ReactNode }) {
  const [repo, setRepo] = useState<Repository | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "ready" });
  const [booted, setBooted] = useState(false);
  const [sessionId, setSessionId] = useState("");
  // One personal Archive in both deployment modes. "sample" is reachable only from Settings → research tools.
  const [collection, setCollectionState] = useState<Collection>("personal");
  const [data, setData] = useState<CollectionData | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [hasSession, setHasSession] = useState(false);
  const [origin, setOriginState] = useState<ExploreOrigin>(DEFAULT_ORIGIN);
  const [appearance, setAppearanceState] = useState<AppearancePref>("auto");
  const [theme, setTheme] = useState<Theme>("day");
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [account, setAccount] = useState<StudyAccount | null | undefined>(undefined);
  const loadSeq = useRef(0);

  /* boot */
  useEffect(() => {
    setSessionId(readSessionId());
    try {
      migratePrefs(localStorage);
      const o = JSON.parse(localStorage.getItem(ORIGIN_KEY) ?? "null") as ExploreOrigin | null;
      if (o && Number.isFinite(o.lat) && Number.isFinite(o.lng) && o.name) setOriginState(o);
      const p = localStorage.getItem(APPEARANCE_KEY);
      if (p === "day" || p === "night" || p === "auto") setAppearanceState(p);
    } catch {
      /* storage unavailable: defaults */
    }
    const r = createRepo();
    setRepo(r.repo);
    setStatus(r.status);
    setBooted(true);
  }, []);

  /* appearance: apply now, at the 06:00/18:00 boundary, and when the app returns to the foreground */
  useEffect(() => {
    const apply = () => {
      const t = themeFor(appearance);
      setTheme(t);
      document.documentElement.dataset.theme = t;
      document.documentElement.dataset.appearance = appearance;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "night" ? "#241C17" : "#FFF6EF");
    };
    apply();
    const iv = window.setInterval(apply, 30_000);
    const onVis = () => !document.hidden && apply();
    document.addEventListener("visibilitychange", onVis);
    const onStorage = (e: StorageEvent) => {
      if (e.key === APPEARANCE_KEY && (e.newValue === "day" || e.newValue === "night" || e.newValue === "auto")) setAppearanceState(e.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("storage", onStorage);
    };
  }, [appearance]);

  const setAppearance = useCallback((p: AppearancePref) => {
    setAppearanceState(p);
    try {
      localStorage.setItem(APPEARANCE_KEY, p);
    } catch {
      /* ignore */
    }
  }, []);

  const load = useCallback(async (r: Repository, c: Collection) => {
    const seq = ++loadSeq.current;
    setDataLoading(true);
    setDataError(null);
    try {
      const sess = await r.hasSession();
      setHasSession(sess);
      if (!sess) {
        if (seq === loadSeq.current) setData({ collection: c, soundmarks: [], playlists: [] });
        return;
      }
      if (c === "sample") await r.ensureSampleSeeded();
      const [soundmarks, playlists] = await Promise.all([r.listSoundmarks(c), r.listPlaylists(c)]);
      if (seq !== loadSeq.current) return;
      setData({ collection: c, soundmarks, playlists });
    } catch (e) {
      if (seq !== loadSeq.current) return;
      setDataError(e instanceof Error ? e.message : "Could not load data.");
    } finally {
      if (seq === loadSeq.current) setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (repo) void load(repo, collection);
  }, [repo, collection, load]);

  /* study account: check once the repository exists */
  useEffect(() => {
    if (!repo) {
      if (booted) setAccount(null);
      return;
    }
    let live = true;
    repo.currentAccount().then((a) => live && setAccount(a)).catch(() => live && setAccount(null));
    return () => {
      live = false;
    };
  }, [repo, booted]);

  /** after any account change: that account's own Archive (RLS in live, its own storage key in demo) */
  const afterAccountChange = useCallback(async (a: StudyAccount | null) => {
    setData(null);
    setAccount(a);
    if (repo) await load(repo, collection);
  }, [repo, collection, load]);

  const signIn = useCallback(async (username: string, password: string) => {
    if (!repo) throw new RepoError("not_configured", "Accounts need the study database.");
    await afterAccountChange(await repo.signInWithUsername(username, password));
  }, [repo, afterAccountChange]);

  const signUp = useCallback(async (username: string, password: string) => {
    if (!repo) throw new RepoError("not_configured", "Accounts need the study database.");
    await afterAccountChange(await repo.signUpWithUsername(username, password));
  }, [repo, afterAccountChange]);

  const signOut = useCallback(async () => {
    if (repo) await repo.signOut();
    await afterAccountChange(null);
  }, [repo, afterAccountChange]);

  /** Research tools only; never persisted, so every visit starts in the personal Archive. */
  const setCollection = useCallback((c: Collection) => setCollectionState(c), []);

  const setOrigin = useCallback((o: ExploreOrigin) => {
    setOriginState(o);
    try {
      localStorage.setItem(ORIGIN_KEY, JSON.stringify(o));
    } catch {
      /* ignore */
    }
  }, []);

  const refresh = useCallback(async () => {
    if (repo) await load(repo, collection);
  }, [repo, collection, load]);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((m) => (m === msg ? null : m)), 3200);
  }, []);

  const ensureSession = useCallback(async () => {
    if (!repo) return false;
    try {
      await repo.ensureSession();
      setHasSession(true);
      return true;
    } catch (e) {
      if (e instanceof RepoError && e.code === "signed_out") setAccount(null); // shows the sign-in screen again
      toast(e instanceof RepoError ? e.message : "Couldn't save — sign in again.");
      return false;
    }
  }, [repo, toast]);

  const log = useCallback(
    (name: EventName, props: EventProps = {}, collectionOverride?: Collection) => {
      if (!repo || !sessionId) return;
      // Logging must never block a core action, and never creates an account by itself.
      repo.logEvent({ sessionId, collection: collectionOverride ?? collection, appMode: APP_MODE, name, props }).catch(() => undefined);
    },
    [repo, sessionId, collection],
  );

  const resolvePhoto = useCallback((p: string) => (repo ? repo.resolvePhoto(p) : Promise.resolve(null)), [repo]);
  const resolveDropPhoto = useCallback((p: string) => (repo ? repo.resolveDropPhoto(p) : Promise.resolve(null)), [repo]);

  const value = useMemo<AppCtx>(
    () => ({
      mode: APP_MODE, config, repo, status, sessionId, collection, setCollection,
      data: data && data.collection === collection ? data : null,
      dataLoading: dataLoading || !booted, dataError, hasSession, refresh, ensureSession, origin, setOrigin,
      appearance, theme, setAppearance, log, toast, resolvePhoto, resolveDropPhoto, account, signIn, signUp, signOut,
    }),
    [config, repo, status, sessionId, collection, setCollection, data, dataLoading, booted, dataError, hasSession, refresh,
      ensureSession, origin, setOrigin, appearance, theme, setAppearance, log, toast, resolvePhoto, resolveDropPhoto, account, signIn,
      signUp, signOut],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(96px+var(--safe-bottom)+var(--player-h,0px))] z-[1200] flex justify-center px-4">
        {toastMsg && (
          <div className="pointer-events-auto max-w-[90vw] rounded-full bg-primary px-5 py-3 text-center text-[13px] font-medium text-on-primary shadow-lg fade-in">{toastMsg}</div>
        )}
      </div>
    </Ctx.Provider>
  );
}

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
