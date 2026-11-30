"use client";

import { Suspense } from "react";
import { AppShell, Ready } from "@/components/AppShell";
import { PlaylistBuilder } from "@/components/PlaylistBuilder";

export default function NewPlaylistPage() {
  return (
    <AppShell>
      <Ready>
        <Suspense>
          <PlaylistBuilder />
        </Suspense>
      </Ready>
    </AppShell>
  );
}
