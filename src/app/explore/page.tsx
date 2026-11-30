"use client";

import { AppShell, Ready } from "@/components/AppShell";
import { ExploreScreen } from "@/components/explore/ExploreScreen";

export default function ExplorePage() {
  return (
    <AppShell>
      <Ready>
        <ExploreScreen />
      </Ready>
    </AppShell>
  );
}
