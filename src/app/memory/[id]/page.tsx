"use client";

import { useParams } from "next/navigation";
import { AppShell, Ready } from "@/components/AppShell";
import { MemoryDetail } from "@/components/MemoryDetail";

export default function MemoryPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell>
      <Ready>
        <MemoryDetail id={decodeURIComponent(id)} />
      </Ready>
    </AppShell>
  );
}
