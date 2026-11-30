"use client";

import { AppShell, Ready } from "@/components/AppShell";
import { CaptureFlow } from "@/components/capture/CaptureFlow";

export default function CapturePage() {
  return (
    <AppShell>
      <Ready>
        <CaptureFlow />
      </Ready>
    </AppShell>
  );
}
