"use client";

import { useParams } from "next/navigation";
import { Suspense } from "react";
import { AppShell, Ready } from "@/components/AppShell";
import { PublicDropView } from "@/components/drops/PublicDropView";
import { Spinner } from "@/components/ui";

export default function DropPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell wide={false} hideMobileNav>
      <Ready>
        <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
          <PublicDropView id={decodeURIComponent(id)} />
        </Suspense>
      </Ready>
    </AppShell>
  );
}
