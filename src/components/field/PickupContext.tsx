"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { savedIdFor, savedPositions } from "@/lib/discovery/entries";
import type { Emotion, PickupResult, PublicDrop } from "@/lib/domain/types";
import { uuid } from "@/lib/repo/demoRepo";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { ReflectionSheet } from "./ReflectionSheet";

type RowState = "saving" | "saved" | "error";

interface PickupCtx {
  /** transient optimistic state per `${dropId}:${position}` */
  rowState: (dropId: string, position: number) => RowState | null;
  isSaved: (drop: PublicDrop, position: number) => boolean;
  savedSet: (drop: PublicDrop) => Set<number>;
  /** One-tap save (optimistic, rolled back on error). Returns the server result or null on failure. */
  pickUp: (drop: PublicDrop, positions: number[], opts?: { emotion?: Emotion | null; reflection?: string | null; quiet?: boolean }) => Promise<PickupResult | null>;
  /** open the optional "add a feeling / note" sheet for a saved item */
  reflect: (drop: PublicDrop, position: number) => void;
  /** increments after every successful save (activity lists refetch) */
  version: number;
}

const Ctx = createContext<PickupCtx | null>(null);

export function PickupProvider({ children }: { children: ReactNode }) {
  const { repo, data, refresh, ensureSession, log, toast } = useApp();
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [version, setVersion] = useState(0);
  const [reflecting, setReflecting] = useState<{ drop: PublicDrop; position: number; soundmarkId: string } | null>(null);
  const inflight = useRef(new Set<string>());
  const mine = useMemo(() => data?.soundmarks ?? [], [data]);

  const savedSet = useCallback((drop: PublicDrop) => savedPositions(drop, mine), [mine]);
  const isSaved = useCallback(
    (drop: PublicDrop, position: number) => rows[`${drop.id}:${position}`] === "saved" || savedPositions(drop, mine).has(position),
    [rows, mine],
  );
  const rowState = useCallback((dropId: string, position: number) => rows[`${dropId}:${position}`] ?? null, [rows]);

  const pickUp = useCallback<PickupCtx["pickUp"]>(
    async (drop, positions, opts = {}) => {
      if (!repo) return null;
      const keys = (positions.length ? positions : [-1]).map((p) => `${drop.id}:${p}`);
      if (keys.some((k) => inflight.current.has(k))) return null; // a double tap while saving does nothing
      keys.forEach((k) => inflight.current.add(k));
      setRows((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, "saving" as const])) }));
      try {
        if (!(await ensureSession())) throw new RepoError("no_session", "Couldn't start a guest session.");
        // a pickup keeps the Drop's feeling (and so its colour) unless the person chose their own (or none) in the sheet
        const emotion = opts.emotion !== undefined ? opts.emotion : drop.emotion;
        const res = await repo.pickUpDrop({ requestId: uuid(), drop, positions, emotion, reflection: opts.reflection ?? null });
        setRows((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, "saved" as const])) }));
        const fresh = res.created.length + res.restored.length;
        log("pickup_completed", {
          kind: drop.kind, songs: fresh, requested: positions.length || 1, total: drop.items.length, alreadySaved: res.existing.length,
          source: drop.contentSource, withReflection: !!opts.reflection, withFeeling: !!emotion,
        });
        if (!opts.quiet) {
          toast(fresh === 0 ? "Already in your Archive" : `${fresh === 1 ? "1 song" : `${fresh} songs`} saved to your Archive`);
        }
        if (fresh > 0) setVersion((v) => v + 1);
        await refresh();
        return res;
      } catch (e) {
        setRows((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, "error" as const])) })); // rollback to an unsaved, retryable state
        toast(e instanceof RepoError ? e.message : "Not saved — check your connection and try again.");
        return null;
      } finally {
        keys.forEach((k) => inflight.current.delete(k));
      }
    },
    [repo, ensureSession, refresh, log, toast],
  );

  const reflect = useCallback(
    (drop: PublicDrop, position: number) => {
      const id = savedIdFor(drop, position, mine);
      if (id) setReflecting({ drop, position, soundmarkId: id });
    },
    [mine],
  );

  const value = useMemo(() => ({ rowState, isSaved, savedSet, pickUp, reflect, version }), [rowState, isSaved, savedSet, pickUp, reflect, version]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <ReflectionSheet target={reflecting} onClose={() => setReflecting(null)} />
    </Ctx.Provider>
  );
}

export function usePickup(): PickupCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePickup outside PickupProvider");
  return v;
}
