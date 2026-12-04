import type { ReactNode } from "react";
import { ExploreLayout } from "@/components/field/ExploreLayout";

/** Shared Explore layout: one persistent map (never re-created on route changes) + route-backed panel/pages. */
export default function Layout({ children }: { children: ReactNode }) {
  return <ExploreLayout>{children}</ExploreLayout>;
}
