"use client";

import { useRouter } from "next/navigation";
import { Suspense } from "react";
import { AppShell, Ready } from "@/components/AppShell";
import { SoundMapScreen } from "@/components/SoundMapScreen";

export default function ArchiveMapPage() {
  const router = useRouter();
  return (
    <AppShell>
      <Ready>
        <Suspense>
          <SoundMapScreen onBack={() => router.push("/archive")} />
        </Suspense>
      </Ready>
    </AppShell>
  );
}
