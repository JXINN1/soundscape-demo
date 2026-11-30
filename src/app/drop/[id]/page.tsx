"use client";

import { useParams } from "next/navigation";
import { AppShell, Ready } from "@/components/AppShell";
import { PublicDropView } from "@/components/drops/PublicDropView";

export default function DropPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell wide={false}>
      <Ready>
        <PublicDropView id={decodeURIComponent(id)} />
      </Ready>
    </AppShell>
  );
}
