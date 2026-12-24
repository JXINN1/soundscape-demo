"use client";

import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { KeepsakeOffers } from "@/components/business/Keepsakes";
import { ButtonLink, PageIntro } from "@/components/ui";

/** The core experience is free; keepsakes are pre-launch products with a real waitlist (no payment). */
export default function ProductsPage() {
  return (
    <AppShell wide={false}>
      <PageIntro
        eyebrow="Soundscape beta"
        title="Free to explore, capture and share."
        subtitle="Exploring, capturing, Drops, Pickups, your archive, playlists and Wrapped are free. Keepsakes turn your memories into things you can hold — join a waitlist to get one first."
      />
      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/edition">Make a Memory Album</ButtonLink>
        <ButtonLink href="/partners" variant="secondary">Soundscape for places</ButtonLink>
      </div>
      <KeepsakeOffers />
      <p className="meta mt-6">Credits you earn on the <Link href="/explore/contributors" className="underline">Top Contributors</Link> board are for song recognitions and can&apos;t be bought.</p>
    </AppShell>
  );
}
