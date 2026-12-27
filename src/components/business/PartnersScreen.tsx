"use client";

import { useMemo } from "react";
import { INSIGHT_MIN_CONTRIBUTORS, KEEPSAKES } from "@/lib/business/catalog";
import { placeInsights } from "@/lib/business/insights";
import { emotionLabel } from "@/lib/domain/emotions";
import { core, moodKey } from "@/lib/mood/rules";
import { useField } from "../field/FieldData";
import { ButtonLink, Icon, Orb } from "../ui";
import { PartnerOffers } from "./Keepsakes";
import { FeaturedPickPreview, InsightsReport, SponsorPreview } from "./Previews";

const PART = { morning: "Mornings", afternoon: "Afternoons", evening: "Evenings", night: "Late nights" } as const;

/** Soundscape for places — the B2B side: what partners get, interactive previews, plans and the model behind it. */
export function PartnersScreen() {
  const field = useField();
  const live = useMemo(() => placeInsights(field.drops ?? []).filter((p) => p.community).slice(0, 6), [field.drops]);

  return (
    <div className="pt-page">
      <header className="pt-hero">
        <p className="pt-eyebrow">Soundscape for places</p>
        <h1 className="pt-title">Turn the music people love into visits.</h1>
        <p className="pt-sub">Soundscape is where students keep the songs of the places they live in. Cafés, venues and campus events can be part of those memories — curate the soundtrack of your spot, see how it feels, and reward the people who bring it to life.</p>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="#offers">See plans</ButtonLink>
          <ButtonLink href="#insights" variant="secondary">Preview a report</ButtonLink>
        </div>
      </header>

      <ul className="pt-props">
        <li><Icon name="map" className="h-5 w-5" /><div><b>Be found through music</b><span>Your Picks greet everyone who opens the map near you — and every song they keep leads back to your door.</span></div></li>
        <li><Icon name="sparkle" className="h-5 w-5" /><div><b>Understand the mood of your place</b><span>Feelings, songs and peak hours around your spot, month by month. Aggregated, never individual.</span></div></li>
        <li><Icon name="gift" className="h-5 w-5" /><div><b>Rewards that bring people back</b><span>Sponsor the weekly top contributors and become part of the campus ritual.</span></div></li>
      </ul>

      <section id="insights" className="pt-feature" aria-labelledby="pt-ins-h">
        <div className="pt-copy">
          <p className="pt-eyebrow">Place Insights · ₩29,000 / month</p>
          <h2 id="pt-ins-h" className="pt-h2">Know how your place feels.</h2>
          <p>Every month you get a report on the music moments around your spot: which feelings dominate, which songs people keep, when they happen and how many come back.</p>
          <ul className="pt-points">
            <li><Icon name="check" className="h-4 w-4" />Set the in-store playlist to the mood people already bring</li>
            <li><Icon name="check" className="h-4 w-4" />Plan events and promotions around your real peak hours</li>
            <li><Icon name="check" className="h-4 w-4" />Track whether your Picks are getting kept, month over month</li>
          </ul>
          <p className="meta">Shown only once {INSIGHT_MIN_CONTRIBUTORS}+ different listeners shared music at a place. No names, notes or photos — ever.</p>
        </div>
        <InsightsReport />
      </section>

      {live.length > 0 && (
        <section className="pt-section" aria-labelledby="pt-live-h">
          <h2 id="pt-live-h" className="pt-h3">Places with insights on the KAIST map</h2>
          <ul className="pt-insights">
            {live.map((p) => (
              <li key={p.placeId} className="pt-place" style={{ ["--tone" as string]: core(moodKey(p.community!.topFeeling), 2) }}>
                <Orb emotion={p.community!.topFeeling} depth={3} size={40} />
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-[15px]">{p.name}</b>
                  <span className="block text-[12.5px] text-muted">
                    {p.community!.topFeeling ? `${Math.round(p.community!.topFeelingShare * 100)}% ${emotionLabel(p.community!.topFeeling)}` : "Mixed feelings"}{p.community!.busiest ? ` · busiest: ${PART[p.community!.busiest].toLowerCase()}` : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="pt-feature is-flip" aria-labelledby="pt-fp-h">
        <div className="pt-copy">
          <p className="pt-eyebrow">Featured Pick · ₩49,000 / month</p>
          <h2 id="pt-fp-h" className="pt-h2">Put your place on the music map.</h2>
          <p>Choose up to five songs that sound like your place. They appear on a highlighted pin, at the top of Pick up nearby and on their own song page — labelled with your name and a note from you.</p>
          <ul className="pt-points">
            <li><Icon name="check" className="h-4 w-4" />“Picked by” label, your note and one tap to directions</li>
            <li><Icon name="check" className="h-4 w-4" />Change your songs any time — seasonal menus, events, new releases</li>
            <li><Icon name="check" className="h-4 w-4" />See every pickup of your Picks in the monthly report</li>
          </ul>
        </div>
        <FeaturedPickPreview />
      </section>

      <section className="pt-feature" aria-labelledby="pt-sp-h">
        <div className="pt-copy">
          <p className="pt-eyebrow">Sponsored rewards · add-on</p>
          <h2 id="pt-sp-h" className="pt-h2">Reward the people who make campus sound good.</h2>
          <p>Every week the top contributors — the listeners whose Drops people keep most — earn rewards. Sponsor them with a drink, a discount or a ticket, and your name appears on the ranking, in the winners&apos; reward history and on your pin.</p>
          <p className="meta">Add it when you join the Featured Pick waitlist.</p>
        </div>
        <SponsorPreview />
      </section>

      <section className="pt-section" aria-labelledby="pt-how-h">
        <h2 id="pt-how-h" className="pt-h2">How it works</h2>
        <ol className="pt-steps">
          <li><b>Join the waitlist</b><span>Tell us your place and how to reach you. No payment, no contract.</span></li>
          <li><b>We set up your spot</b><span>Pick your songs and note together with us — live within a week.</span></li>
          <li><b>See it working</b><span>Your monthly report shows the moods, pickups and peak hours at your place.</span></li>
        </ol>
      </section>

      <section id="offers" className="pt-section" aria-labelledby="pt-off-h">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="pt-off-h" className="pt-h2">Plans</h2>
          <span className="meta">Beta pricing · join the waitlist, pay nothing now</span>
        </div>
        <PartnerOffers />
      </section>

      <section className="pt-section" aria-labelledby="pt-model-h">
        <h2 id="pt-model-h" className="pt-h2">Why it works</h2>
        <div className="pt-model">
          <div className="pt-loop" aria-label="Growth loop">
            <span>Students capture songs where they happen</span>
            <span>They share them as Drops on the map</span>
            <span>Others pick them up — points and rewards</span>
            <span>Credits unlock more song recognitions</span>
            <span>Invites and Wrapped cards bring friends in</span>
          </div>
          <ul className="pt-streams">
            <li><b>Places</b><span>Featured Picks, Place Insights and sponsored rewards for cafés and venues around campus.</span></li>
            <li><b>Keepsakes</b><span>Printed albums and NFC tags made from memories listeners already keep — {KEEPSAKES.map((k) => `${k.name} ${k.price}`).join(" · ")}.</span></li>
            <li><b>Events & campuses</b><span>A music field per festival, open day or club week, with a shared recap for everyone who came.</span></li>
          </ul>
        </div>
        <p className="meta">The core app stays free for listeners. Credits are earned by contributing and can&apos;t be bought, so rankings stay fair — and worth sponsoring.</p>
      </section>

      <section className="pt-section" aria-labelledby="pt-faq-h">
        <h2 id="pt-faq-h" className="pt-h2">Questions</h2>
        <div className="pt-faq">
          <details><summary>Do I pay anything to join the waitlist?</summary><p>No. Joining is free and non-binding. We contact you to confirm details and pricing before anything starts.</p></details>
          <details><summary>What data do I see about visitors?</summary><p>Only aggregated, anonymous trends for your place — feelings, songs, hours and returning share — and only once enough different listeners are active there. Never names, notes, photos or individual movements.</p></details>
          <details><summary>Can I change my Featured Picks?</summary><p>Yes, any time. Many places rotate songs with the season or around events.</p></details>
          <details><summary>Can I cancel?</summary><p>Yes. Leave the waitlist from this page and your contact details are deleted.</p></details>
        </div>
      </section>
    </div>
  );
}
