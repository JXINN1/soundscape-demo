"use client";

import { AppShell, Ready } from "@/components/AppShell";
import { CollectionsScreen } from "@/components/archive/Collections";

export default function CollectionsPage() {
  return (
    <AppShell>
      <Ready>
        <CollectionsScreen />
      </Ready>
    </AppShell>
  );
}
