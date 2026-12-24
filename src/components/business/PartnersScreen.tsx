"use client";

import Link from "next/link";
import { useMemo } from "react";
import { INSIGHT_MIN_CONTRIBUTORS, KEEPSAKES, PARTNER_OFFERS } from "@/lib/business/catalog";
import { fieldTotals, placeInsights } from "@/lib/business/insights";
import { emotionLabel } from "@/lib/domain/emotions";
import { core, moodKey } from "@/lib/mood/rules";
import { useApp } from "../AppProvider";
import { useField } from "../field/FieldData";
import { ButtonLink, Icon, Notice, Orb, PageIntro, Spinner } from "../ui";
import { PartnerOffers, useWaitlist, waitlistTotal } from "./Keepsakes";

const PART = { morning: "Mornings", afternoon: "Afternoons", evening: "Evenings", night: "Late nights" } as const;

/** Soundscape for places: the B2B side — value, real anonymous place insights, partner offers and the business model. */
export function PartnersScreen() {
  const { mode } = useApp();
  const field = useField();
  const totals = useMemo(() => fieldTotals(field.drops ?? []), [field.drops]);
  const insights = useMemo(() => placeInsights(field.drops ?? []).slice(0, 8), [field.drops]);
  const { state } = useWaitlist();
  const keepsakeWaiting = waitlistTotal(state, KEEPSAKES.map((k) => k.id));
  const partnerWaiting = waitlistTotal(state, PARTNER_OFFERS.map((k) => k.id));
  const offlineTotal = KEEPSAKES.reduce((n, k) => n + (state?.offline?.[k.id] ?? 0), 0);

  return (
    <div className="pt-page">
      <PageIntro
        eyebrow="Soundscape for places"
        title="Be part of the music people keep."
        subtitle="Cafés, venues, campuses and events: curate the songs at your spot, understand how your place feels, and give visitors a memory they take home."
        action={<ButtonLink href="#offers">See partner offers</ButtonLink>}
      />

      <ul className="pt-props">
        <li><Icon name="music" className="h-5 w-5" /><div><b>Your place on the map</b><span>Your Picks greet everyone who opens the map nearby — and they can keep them.</span></div></li>
        <li><Icon name="sparkle" className="h-5 w-5" /><div><b>Mood, not surveillance</b><span>Aggregated feelings and moments around your place. Never individual people, notes or photos.</span></div></li>
        <li><Icon name="gift" className="h-5 w-5" /><div><b>Rewards that bring people back</b><span>Sponsor contributor rewards — a coffee for this week&apos;s top Drops near you.</span></div></li>
      </ul>

      <section className="pt-section" aria-labelledby="pt-now-h">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="pt-now-h" className="pt-h2">The KAIST field right now</h2>
          <span className="meta">{mode === "demo" ? "Preview: starter Picks + your own test data" : "Live data from the public map"}</span>
        </div>
        {field.loading && !field.drops ? <Spinner label="Reading the map…" /> : field.error ? <Notice tone="error">{field.error}</Notice> : (
          <dl className="pt-stats">
            <div><dt>Places with music</dt><dd>{totals.places}</dd></div>
            <div><dt>Songs on the map</dt><dd>{totals.songs}</dd></div>
            <div><dt>Listener Drops</dt><dd>{totals.communityDrops}</dd></div>
            <div><dt>Contributors</dt><dd>{totals.contributors}</dd></div>
            <div><dt>On keepsake waitlists</dt><dd>{state ? keepsakeWaiting : "…"}</dd>{offlineTotal > 0 && <span className="meta">incl. {offlineTotal} offline</span>}</div>
            <div><dt>Partners interested</dt><dd>{state ? partnerWaiting : "…"}</dd></div>
          </dl>
        )}
      </section>

      <section className="pt-section" aria-labelledby="pt-ins-h">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="pt-ins-h" className="pt-h2">Place Insights — a live sample</h2>
          <span className="meta">Real, anonymous, public data · shown once {INSIGHT_MIN_CONTRIBUTORS}+ listeners dropped at a place</span>
        </div>
        {insights.length === 0 ? <p className="meta">No places yet.</p> : (
          <ul className="pt-insights">
            {insights.map((p) => (
              <li key={p.placeId} className="pt-place" style={{ ["--tone" as string]: core(moodKey(p.community?.topFeeling ?? null), 2) }}>
                <Orb emotion={p.community?.topFeeling ?? null} depth={3} size={40} />
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-[15px]">{p.name}</b>
                  {p.community ? (
                    <span className="block text-[12.5px] text-muted">
                      {p.community.drops} Drops · {p.community.contributors} listeners · {p.community.topFeeling ? `${Math.round(p.community.topFeelingShare * 100)}% ${emotionLabel(p.community.topFeeling)}` : "mixed feelings"}{p.community.busiest ? ` · ${PART[p.community.busiest]}` : ""}
                    </span>
                  ) : (
                    <span className="block text-[12.5px] text-muted">{p.picks} Soundscape {p.picks === 1 ? "Pick" : "Picks"} · {p.contributors < INSIGHT_MIN_CONTRIBUTORS ? `insights unlock at ${INSIGHT_MIN_CONTRIBUTORS} listeners (${p.contributors} so far)` : ""}</span>
                  )}
                </div>
                <Link href={`/explore/places/${encodeURIComponent(field.places.find((f) => f.drops.some((d) => d.place.id === p.placeId))?.routeId ?? p.placeId)}`} className="pt-open" aria-label={`Open ${p.name} on the map`}>
                  <Icon name="chevron" className="h-5 w-5" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="offers" className="pt-section" aria-labelledby="pt-off-h">
        <h2 id="pt-off-h" className="pt-h2">Partner offers</h2>
        <PartnerOffers />
        <p className="meta">Proposed beta pricing. Registering interest creates no contract and no payment — we&apos;ll reach out through the app first.</p>
      </section>

      <section className="pt-section" aria-labelledby="pt-model-h">
        <h2 id="pt-model-h" className="pt-h2">How Soundscape grows</h2>
        <div className="pt-model">
          <div className="pt-loop" aria-label="Growth loop">
            <span>Capture a song where it happens</span>
            <span>Share it as a Drop</span>
            <span>Others pick it up → points</span>
            <span>Credits → more recognitions</span>
            <span>Invite friends · share Wrapped</span>
          </div>
          <ul className="pt-streams">
            <li><b>Keepsakes</b><span>Printed albums and NFC tags from memories people already made — {KEEPSAKES.map((k) => `${k.name} ${k.price}`).join(" · ")}.</span></li>
            <li><b>Places</b><span>Featured Picks and Place Insights subscriptions for cafés and venues near the map&apos;s busiest spots.</span></li>
            <li><b>Events & campuses</b><span>A field per festival, open day or club week, with a shared recap for everyone who came.</span></li>
          </ul>
        </div>
        <p className="meta">The core app stays free. Credits are earned by contributing and can&apos;t be bought, so the ranking stays fair.</p>
      </section>
    </div>
  );
}
