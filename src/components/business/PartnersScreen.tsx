"use client";

import Link from "next/link";
import { useMemo } from "react";
import { INSIGHT_MIN_CONTRIBUTORS, KEEPSAKES } from "@/lib/business/catalog";
import { placeInsights } from "@/lib/business/insights";
import { emotionLabel } from "@/lib/domain/emotions";
import { core, moodKey } from "@/lib/mood/rules";
import { useField } from "../field/FieldData";
import { ButtonLink, Icon, Orb, PageIntro } from "../ui";
import { PartnerOffers } from "./Keepsakes";

const PART = { morning: "Mornings", afternoon: "Afternoons", evening: "Evenings", night: "Late nights" } as const;

/** Soundscape for places: the B2B side — value, real anonymous place insights, partner offers and the business model. */
export function PartnersScreen() {
  const field = useField();
  const live = useMemo(() => placeInsights(field.drops ?? []).filter((p) => p.community).slice(0, 6), [field.drops]);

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

      <section className="pt-section" aria-labelledby="pt-ins-h">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="pt-ins-h" className="pt-h2">What a Place Insights report shows</h2>
          <span className="meta">Anonymous and aggregated · a place appears once {INSIGHT_MIN_CONTRIBUTORS}+ different listeners dropped there</span>
        </div>
        <ExampleReport />
        {live.length > 0 && (
          <>
            <h3 className="mono text-[11px] uppercase tracking-[0.1em] text-muted">Live on the KAIST map now</h3>
            <ul className="pt-insights">
              {live.map((p) => (
                <li key={p.placeId} className="pt-place" style={{ ["--tone" as string]: core(moodKey(p.community!.topFeeling), 2) }}>
                  <Orb emotion={p.community!.topFeeling} depth={3} size={40} />
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-[15px]">{p.name}</b>
                    <span className="block text-[12.5px] text-muted">
                      {p.community!.drops} Drops · {p.community!.contributors} listeners · {p.community!.topFeeling ? `${Math.round(p.community!.topFeelingShare * 100)}% ${emotionLabel(p.community!.topFeeling)}` : "mixed feelings"}{p.community!.busiest ? ` · ${PART[p.community!.busiest]}` : ""}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </>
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

/** A clearly labelled example of the monthly report a partner place receives (illustrative numbers). */
function ExampleReport() {
  const hours = [2, 3, 5, 8, 6, 4, 7, 9, 6, 3];
  const feelings: [string, number, Parameters<typeof core>[0]][] = [["Calm", 38, "calm"], ["Nostalgic", 24, "nostalgic"], ["Happy", 21, "happy"], ["Romantic", 17, "romantic"]];
  return (
    <article className="pt-report" aria-label="Example Place Insights report (illustrative data)">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="mono text-[11px] uppercase tracking-[0.1em] text-muted">Monthly report · your café</p>
          <b className="text-[18px] tracking-[-0.02em]">How your place sounded this month</b>
        </div>
        <span className="pt-example">Example data</span>
      </div>
      <div className="pt-report-grid">
        <div>
          <h3 className="pt-report-h">Feelings near you</h3>
          <div className="wr-bar" aria-hidden>{feelings.map(([l, n, k]) => <span key={l} style={{ flexGrow: n, background: core(k, 4) }} />)}</div>
          <ul className="mt-2 grid gap-1 text-[13px]">{feelings.map(([l, n, k]) => <li key={l} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: core(k, 4) }} />{l}<b className="mono ml-auto">{n}%</b></li>)}</ul>
        </div>
        <div>
          <h3 className="pt-report-h">When people keep songs here</h3>
          <div className="pt-hours" aria-hidden>{hours.map((h, i) => <span key={i} style={{ height: `${h * 10}%` }} />)}</div>
          <div className="mono flex justify-between text-[10.5px] text-muted"><span>10:00</span><span>15:00</span><span>20:00</span></div>
        </div>
        <div>
          <h3 className="pt-report-h">Most kept at your place</h3>
          <ol className="grid gap-1.5 text-[13px]">
            <li><b>Your Pick #1</b> <span className="text-muted">· most picked up</span></li>
            <li><b>A listener&apos;s Drop</b> <span className="text-muted">· trending this week</span></li>
            <li><b>Your Pick #3</b> <span className="text-muted">· most played</span></li>
          </ol>
        </div>
      </div>
      <p className="meta">Illustration of the report format — real reports use your place&apos;s anonymous, aggregated activity only. Never individual listeners, notes or photos.</p>
    </article>
  );
}
