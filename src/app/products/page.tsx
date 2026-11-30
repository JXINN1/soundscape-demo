"use client";

import { AppShell } from "@/components/AppShell";
import { ProductInterest } from "@/components/archive/AlbumBuilder";
import { ButtonLink, PageIntro } from "@/components/ui";

/** Replaces the retired Premium upgrade flow: the core experience is free; products are proposals only. */
export default function ProductsPage() {
  return (
    <AppShell wide={false}>
      <PageIntro
        eyebrow="Soundscape beta"
        title="Free to explore, capture and share."
        subtitle="Exploring, capturing, Drops, Pickups, your archive and playlists are free during the beta. The products below are proposals we're testing — no payment is collected."
      />
      <ButtonLink href="/edition">Make a Memory Album</ButtonLink>
      <ProductInterest />
    </AppShell>
  );
}
