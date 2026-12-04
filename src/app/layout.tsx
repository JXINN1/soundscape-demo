import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { MapToneFilters } from "@/components/MapToneFilters";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { AppProvider } from "@/components/AppProvider";
import { AuthGate } from "@/components/auth/AuthGate";
import { NavTracker } from "@/components/field/NavTracker";
import { PickupProvider } from "@/components/field/PickupContext";
import { PlayerProvider } from "@/components/player/PlayerProvider";
import { APPEARANCE_BOOT_SCRIPT } from "@/lib/appearance";

export const metadata: Metadata = {
  title: "Soundscape — KAIST Shared Field",
  description: "Discover songs and moments people have left at places. Capture your own. Build a personal musical world.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFF6EF" },
    { media: "(prefers-color-scheme: dark)", color: "#241C17" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const config = { testTools: process.env.ENABLE_PROTOTYPE_TEST_TOOLS !== "false" };
  return (
    <html lang="en" data-theme="day" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        {/* Sets the Daylight/Nighttime theme before first paint to avoid a wrong-theme flash. */}
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOT_SCRIPT }} />
      </head>
      <body>
        <MapToneFilters />
        <AppProvider config={config}>
          <PickupProvider>
            <PlayerProvider>
              <NavTracker />
              <AuthGate>{children}</AuthGate>
            </PlayerProvider>
          </PickupProvider>
        </AppProvider>
      </body>
    </html>
  );
}
