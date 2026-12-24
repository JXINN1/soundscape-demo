"use client";

import { AppShell } from "@/components/AppShell";
import { PartnersScreen } from "@/components/business/PartnersScreen";
import { FieldProvider } from "@/components/field/FieldData";

export default function PartnersPage() {
  return (
    <AppShell>
      <FieldProvider>
        <PartnersScreen />
      </FieldProvider>
    </AppShell>
  );
}
