"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { WrappedStory } from "@/components/wrapped/WrappedStory";

function Inner() {
  const q = Number(useSearchParams()?.get("year"));
  const now = new Date();
  // early January still shows the year that just ended
  const year = Number.isInteger(q) && q > 2000 && q <= now.getFullYear() ? q : now.getMonth() === 0 && now.getDate() <= 15 ? now.getFullYear() - 1 : now.getFullYear();
  return <WrappedStory year={year} />;
}

export default function WrappedPage() {
  return (
    <AppShell wide={false}>
      <Suspense fallback={null}>
        <Inner />
      </Suspense>
    </AppShell>
  );
}
