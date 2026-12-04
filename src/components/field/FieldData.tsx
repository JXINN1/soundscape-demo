"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { entriesOf, HUBS_BY_KEY, placeRouteId, type TrackEntry } from "@/lib/discovery/entries";
import type { ChartsQuery, FieldCharts } from "@/lib/discovery/rankings";
import { groupByPlace, type PlaceGroup } from "@/lib/domain/drops";
import { EMOTIONS, type Emotion, type PublicDrop } from "@/lib/domain/types";
import type { SeedHub } from "@/lib/fields/seedTypes";
import { KAIST_FIELD } from "@/lib/fields/kaist";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { usePickup } from "./PickupContext";

export interface FieldPlace extends PlaceGroup {
  routeId: string;
  hub: SeedHub | null;
  curated: number;
  community: number;
}

interface FieldCtx {
  fieldKey: string;
  drops: PublicDrop[] | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  entries: TrackEntry[];
  places: FieldPlace[];
  placeByRoute: Map<string, FieldPlace>;
}

const Ctx = createContext<FieldCtx | null>(null);

export function groupField(drops: PublicDrop[]): FieldPlace[] {
  return groupByPlace(drops).map((g) => {
    const place = g.drops[0].place;
    const routeId = placeRouteId(place);
    return {
      ...g,
      key: routeId,
      routeId,
      hub: place.catalogKey ? HUBS_BY_KEY.get(place.catalogKey) ?? null : null,
      curated: g.drops.filter((d) => d.contentSource === "curated").length,
      community: g.drops.filter((d) => d.contentSource === "community").length,
    };
  }).sort((a, b) => (a.hub?.order ?? 99) - (b.hub?.order ?? 99) || a.name.localeCompare(b.name));
}

/** The whole KAIST field (curated + community, all time) loaded once for every Explore route. */
export function FieldProvider({ children }: { children: ReactNode }) {
  const { repo } = useApp();
  const [drops, setDrops] = useState<PublicDrop[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    if (!repo) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await repo.fieldDrops({ fieldKey: KAIST_FIELD.key, emotion: null, kind: null });
      if (id === seq.current) setDrops(res);
    } catch (e) {
      if (id === seq.current) setError(e instanceof RepoError ? e.message : "Couldn't load the shared field.");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const entries = useMemo(() => entriesOf(drops ?? []), [drops]);
  const places = useMemo(() => groupField(drops ?? []), [drops]);
  const placeByRoute = useMemo(() => new Map(places.map((p) => [p.routeId, p])), [places]);
  const value = useMemo(
    () => ({ fieldKey: KAIST_FIELD.key, drops, loading, error, reload, entries, places, placeByRoute }),
    [drops, loading, error, reload, entries, places, placeByRoute],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useField(): FieldCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useField outside FieldProvider");
  return v;
}

export function parseMood(v: string | null): Emotion | null {
  return v && (EMOTIONS as readonly string[]).includes(v) ? (v as Emotion) : null;
}

/** Activity lists for the field or one place; refetched after the person saves something. */
export function useCharts(q: ChartsQuery | null) {
  const { repo, log } = useApp();
  const { version } = usePickup();
  const [charts, setCharts] = useState<FieldCharts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = q ? `${q.fieldKey}|${q.place ?? ""}|${q.window}` : "";
  useEffect(() => {
    if (!repo || !q) return;
    let live = true;
    setError(null);
    repo.fieldCharts(q).then(
      (c) => live && setCharts(c),
      (e) => live && setError(e instanceof RepoError ? e.message : "Couldn't load activity."),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, key, version]);
  useEffect(() => {
    if (q) log("chart_viewed", { place: q.place ? "place" : "field", window: q.window });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { charts: charts && `${charts.field}|${charts.place ?? ""}|${charts.window}` === key ? charts : null, error };
}
