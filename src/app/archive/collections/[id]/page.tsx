"use client";

import { useParams } from "next/navigation";
import { AppShell, Ready } from "@/components/AppShell";
import { AutoCollectionScreen } from "@/components/archive/Collections";

export default function AutoCollectionPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell>
      <Ready>
        <AutoCollectionScreen id={decodeURIComponent(id)} />
      </Ready>
    </AppShell>
  );
}
