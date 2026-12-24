"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { KEEPSAKES, PARTNER_OFFERS, type Offer, type WaitlistProduct, type WaitlistState } from "@/lib/business/catalog";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { Button, cx, Icon } from "../ui";

/** Waitlist state (real counts in live mode; this browser only in the Preview). */
export function useWaitlist() {
  const { repo, account } = useApp();
  const [state, setState] = useState<WaitlistState | null>(null);
  useEffect(() => {
    if (!repo) return;
    let live = true;
    repo.waitlist().then((s) => live && setState(s)).catch(() => live && setState({ counts: {}, mine: {}, source: "live" }));
    return () => {
      live = false;
    };
  }, [repo, account?.userId]);
  return { state, setState };
}

export function OfferCard({ offer, state, onState, spec, note, cta = "Join the waitlist", hideCounts = false }: {
  offer: Offer;
  /** partner offers: no queue numbers, just "interest registered" */
  hideCounts?: boolean;
  state: WaitlistState | null;
  onState: (s: WaitlistState) => void;
  /** what the listener would order (e.g. the album they just made) — stored with the waitlist entry */
  spec?: Record<string, string | number | boolean>;
  note?: string | null;
  cta?: string;
}) {
  const { repo, toast, log } = useApp();
  const [busy, setBusy] = useState(false);
  const mine = state?.mine[offer.id];
  const count = state?.counts[offer.id] ?? 0;
  const offline = state?.offline?.[offer.id] ?? 0;
  const join = useCallback(async () => {
    if (!repo) return;
    setBusy(true);
    try {
      const s = await repo.joinWaitlist(offer.id, note ?? null, spec ?? {});
      onState(s);
      log("premium_interest", { product: offer.id, waitlist: true });
      toast(hideCounts ? `Thanks — interest in ${offer.name} registered.` : `You're on the ${offer.name} waitlist — no order was made and nothing was charged.`);
    } catch (e) {
      toast(e instanceof RepoError ? e.message : "Couldn't join the waitlist.");
    } finally {
      setBusy(false);
    }
  }, [repo, offer, note, spec, onState, log, toast, hideCounts]);
  const leave = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      onState(await repo.leaveWaitlist(offer.id));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className={cx("offer", offer.audience === "partner" && "is-partner", mine && "is-joined")} aria-labelledby={`offer-${offer.id}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 id={`offer-${offer.id}`} className="text-[16px] font-semibold tracking-[-0.01em]">{offer.name}</h3>
        <span className="tag">Pre-launch</span>
      </div>
      <p className="offer-price">{offer.price} <span>{offer.unit}</span></p>
      <p className="text-[13.5px]">{offer.pitch}</p>
      <ul className="offer-list">
        {offer.includes.map((x) => <li key={x}><Icon name="check" className="h-4 w-4 shrink-0" />{x}</li>)}
      </ul>
      <div className="mt-auto grid gap-1.5">
        {mine ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-ok" role="status">{hideCounts ? "Interest registered — we'll be in touch" : `You're #${mine.position} on the waitlist`}</p>
            <button type="button" className="text-[12.5px] text-muted underline" onClick={() => void leave()} disabled={busy}>Leave</button>
          </div>
        ) : (
          <Button small onClick={() => void join()} disabled={busy}>{busy ? "Joining…" : cta}</Button>
        )}
        {hideCounts ? <p className="meta">No contract, no payment — a conversation first.</p> : <p className="meta">
          {state === null ? "…" : count === 0 ? "Be the first on the waitlist." : `${count.toLocaleString()} ${count === 1 ? "person" : "people"} waiting`}
          {offline > 0 ? ` · incl. ${offline} offline sign-ups` : ""}
          {state?.source === "preview" ? " · Preview: in-app sign-ups counted in this browser" : ""} · no payment
        </p>}
      </div>
    </article>
  );
}

/** "Keep it as something more": real waitlists for the physical keepsakes (replaces the old interest buttons). */
export function KeepsakeOffers({ spec, title = "Keep it as something more" }: { spec?: Record<string, string | number | boolean>; title?: string }) {
  const { state, setState } = useWaitlist();
  return (
    <section className="mt-10 grid gap-3" aria-labelledby="keepsakes-h">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="keepsakes-h" className="text-[24px]">{title}</h2>
        <span className="meta">Proposed prices · join the waitlist, pay nothing now</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {KEEPSAKES.map((o) => (
          <OfferCard key={o.id} offer={o} state={state} onState={setState} spec={o.id === "printed_album" ? spec : undefined}
            cta={o.id === "printed_album" && spec ? "Pre-order this album (waitlist)" : "Join the waitlist"} />
        ))}
      </div>
      <p className="meta">Run a café, venue or campus event? <Link href="/partners" className="underline">Soundscape for places</Link></p>
    </section>
  );
}

export function PartnerOffers() {
  const { state, setState } = useWaitlist();
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {PARTNER_OFFERS.map((o) => <OfferCard key={o.id} offer={o} state={state} onState={setState} cta="Register interest" hideCounts />)}
    </div>
  );
}

export const waitlistTotal = (s: WaitlistState | null, ids: WaitlistProduct[]) => ids.reduce((n, id) => n + (s?.counts[id] ?? 0), 0);
