"use client";

import { AppShell, Ready } from "@/components/AppShell";
import { AlbumBuilder } from "@/components/archive/AlbumBuilder";

export default function EditionPage() {
  return (
    <AppShell>
      <Ready>
        <AlbumBuilder />
      </Ready>
    </AppShell>
  );
}
