"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { AppearancePref } from "@/lib/appearance";
import { useApp } from "./AppProvider";
import { cx, Icon, Logo, Notice, type IconName } from "./ui";

const NAV: { href: string; label: string; icon: IconName; match: (p: string) => boolean }[] = [
  { href: "/explore", label: "Explore", icon: "compass", match: (p) => p === "/" || p.startsWith("/explore") || p.startsWith("/drop") },
  { href: "/capture", label: "Drop", icon: "wave", match: (p) => p.startsWith("/capture") },
  {
    href: "/archive",
    label: "Archive",
    icon: "archive",
    match: (p) => ["/archive", "/memory", "/playlists", "/edition", "/map", "/songs", "/products"].some((x) => p.startsWith(x)),
  },
];

export function AppearanceControl({ compact, iconOnly }: { compact?: boolean; iconOnly?: boolean }) {
  const { appearance, setAppearance, theme } = useApp();
  const opts: { id: AppearancePref; label: string; icon: IconName; title: string }[] = [
    { id: "auto", label: "Auto", icon: "auto", title: "Automatic: Daylight 06:00–17:59, Nighttime 18:00–05:59 (local time)" },
    { id: "day", label: "Day", icon: "sun", title: "Daylight" },
    { id: "night", label: "Night", icon: "moon", title: "Nighttime" },
  ];
  if (iconOnly) {
    // one compact button that cycles Auto → Day → Night (map header)
    const i = opts.findIndex((o) => o.id === appearance);
    const cur = opts[i] ?? opts[0];
    const next = opts[(i + 1) % opts.length];
    return (
      <button type="button" onClick={() => setAppearance(next.id)} title={`${cur.title} — switch to ${next.label}`}
        aria-label={`Appearance: ${cur.label} (${theme === "day" ? "Daylight" : "Nighttime"}). Switch to ${next.label}`}
        className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface">
        <Icon name={cur.icon} className="h-[18px] w-[18px]" />
      </button>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <div role="group" aria-label="Appearance" className="inline-flex items-center gap-0.5 rounded-xl border border-line bg-soft p-[3px]">
        {opts.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={appearance === o.id}
            title={o.title}
            onClick={() => setAppearance(o.id)}
            className={cx(
              "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold text-muted transition",
              appearance === o.id && "bg-surface text-ink shadow-[0_1px_5px_#00000012]",
            )}
          >
            <Icon name={o.icon} className="h-[15px] w-[15px]" />
            <span className={compact ? "sr-only min-[400px]:not-sr-only" : ""}>{o.label}</span>
          </button>
        ))}
      </div>
      {!compact && (
        <span className="hidden text-[10.5px] text-muted lg:inline" aria-live="polite">
          {theme === "day" ? "Daylight" : "Nighttime"}
          {appearance === "auto" ? " · local time" : ""}
        </span>
      )}
    </div>
  );
}

export function AppShell({ children, wide = true, hideMobileNav }: { children: ReactNode; wide?: boolean; hideMobileNav?: boolean }) {
  const pathname = usePathname();
  const { status, mode, collection, setCollection } = useApp();

  return (
    <div className={cx("min-h-dvh md:pb-[var(--player-h,0px)]", hideMobileNav ? "pb-[var(--player-h,0px)]" : "pb-[calc(88px+var(--safe-bottom)+var(--player-h,0px))]")}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[2000] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-[1000] border-b border-line bg-canvas/92 pt-[var(--safe-top)] backdrop-blur">
        <div className="mx-auto flex h-[62px] max-w-[1440px] items-center justify-between gap-3 px-4 md:px-8">
          <Link href="/explore" className="flex min-h-11 items-center" aria-label="Soundscape — Explore">
            <Logo />
          </Link>
          <nav aria-label="Main navigation" className="hidden gap-1 md:flex">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={n.match(pathname) ? "page" : undefined}
                className={cx("whitespace-nowrap rounded-xl px-4 py-2.5 text-[14px] font-semibold text-muted hover:text-ink", n.match(pathname) && "bg-soft2 text-ink")}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            <Link href="/archive" aria-label="Your Archive" className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface md:hidden">
              <Icon name="archive" className="h-[18px] w-[18px]" />
            </Link>
            <span className="hidden md:block"><AppearanceControl compact /></span>
            <span className="md:hidden"><AppearanceControl iconOnly /></span>
            <Link href="/settings" aria-label="Settings, account and research tools" className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface">
              <Icon name="user" className="h-[18px] w-[18px]" />
            </Link>
          </div>
        </div>
        {collection === "sample" && (
          <div className="border-t border-line bg-soft">
            <div className="mx-auto flex min-h-9 max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-[12px] md:px-8">
              <span className="tag" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>Legacy sample collection · research view</span>
              <span className="text-muted">Fictional memories kept from earlier versions</span>
              <button type="button" onClick={() => setCollection("personal")} className="font-semibold text-accent underline-offset-2 hover:underline">
                Back to my Archive
              </button>
            </div>
          </div>
        )}
      </header>

      <main id="main" className={cx("mx-auto px-4 pb-10 pt-5 md:px-8 md:pt-7", wide ? "max-w-[1440px]" : "max-w-3xl")}>
        {status.kind === "error" && (
          <Notice tone="error" title="Soundscape isn't fully configured" className="mb-5">
            {status.message} See the README for setup steps.
          </Notice>
        )}
        {children}
      </main>

      <footer className="mx-auto hidden max-w-[1440px] justify-between gap-3 border-t border-line px-8 py-4 text-[11px] text-muted md:flex">
        <span>SOUNDSCAPE · KAIST SHARED FIELD</span>
        <span>Every place has a soundtrack. · {mode === "demo" ? "Demo mode — saved in this browser" : "Beta"}</span>
      </footer>

      <nav aria-label="Mobile navigation" className={cx(hideMobileNav && "hidden", "fixed inset-x-0 bottom-[var(--player-h,0px)] z-[1100] border-t border-line bg-surface/95 pb-[max(8px,var(--safe-bottom))] pt-2 backdrop-blur md:hidden")}>
        <ul className="mx-auto flex max-w-md items-center justify-around px-2">
          {NAV.map((n) => {
            const active = n.match(pathname);
            const capture = n.href === "/capture";
            return (
              <li key={n.href}>
                <Link
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "grid min-h-[54px] min-w-[84px] justify-items-center gap-1 rounded-2xl px-3 py-1.5 text-[11px] font-semibold",
                    capture ? (active ? "bg-accent text-on-accent" : "bg-primary text-on-primary") : active ? "bg-soft2 text-ink" : "text-muted",
                  )}
                >
                  <Icon name={n.icon} className="h-[21px] w-[21px]" />
                  {n.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/** Renders children only when the repository exists (live config present). */
export function Ready({ children }: { children: ReactNode }) {
  const { repo, status } = useApp();
  if (status.kind !== "ready" || !repo) return null;
  return <>{children}</>;
}
