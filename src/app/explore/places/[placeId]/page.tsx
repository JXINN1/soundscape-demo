"use client";

import { useParams } from "next/navigation";
import { PlaceDetail } from "@/components/field/PlaceDetail";

export default function PlacePage() {
  const { placeId } = useParams<{ placeId: string }>();
  return <PlaceDetail routeId={decodeURIComponent(placeId)} />;
}
