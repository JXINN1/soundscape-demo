"use client";

import type { GeoPoint } from "@/lib/domain/types";

export type GeoResult =
  | { status: "ok"; point: GeoPoint }
  | { status: "denied" }
  | { status: "unavailable"; message: string }
  | { status: "timeout" };

const DENIED_KEY = "soundscape.geoDenied";

/** True when this browser session already saw a denial, so we don't keep prompting. */
export function geoPreviouslyDenied(): boolean {
  try {
    return sessionStorage.getItem(DENIED_KEY) === "1";
  } catch {
    return false;
  }
}

export async function permissionState(): Promise<PermissionState | "unknown"> {
  try {
    if (!navigator.permissions?.query) return "unknown";
    const p = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    return p.state;
  } catch {
    return "unknown";
  }
}

export function requestPosition(timeoutMs = 15_000): Promise<GeoResult> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({ status: "unavailable", message: "Location isn't available in this browser." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          status: "ok",
          point: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
            source: "device",
          },
        }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          try {
            sessionStorage.setItem(DENIED_KEY, "1");
          } catch {
            /* ignore */
          }
          resolve({ status: "denied" });
        } else if (err.code === err.TIMEOUT) resolve({ status: "timeout" });
        else resolve({ status: "unavailable", message: "Your position couldn't be determined." });
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}
