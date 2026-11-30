"use client";

import { Suspense } from "react";
import { AppShell, Ready } from "@/components/AppShell";
import { ArchiveScreen } from "@/components/archive/ArchiveScreen";

export default function ArchivePage() {
  return (
    <AppShell>
      <Ready>
        <Suspense>
          <ArchiveScreen />
        </Suspense>
      </Ready>
    </AppShell>
  );
}
