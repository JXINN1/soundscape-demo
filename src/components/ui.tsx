"use client";

import Link from "next/link";
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import { useOrbUrl } from "@/lib/mood/orbs";
import { itemDepth, songKey } from "@/lib/mood/intensity";
import { core, ITEM_DEPTH, moodKey, type Depth } from "@/lib/mood/rules";
import { EMOTIONS, type Emotion, type TrackInfo } from "@/lib/domain/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger" | "accent" | "soft";

const variantClass: Record<Variant, string> = {
  primary: "btn btn-primary",
  secondary: "btn",
  ghost: "btn btn-ghost",
  danger: "btn btn-danger",
  accent: "btn btn-accent",
  soft: "btn btn-soft",
};

export function Button({
  variant = "primary",
  className,
  children,
  block,
  small,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; block?: boolean; small?: boolean }) {
  return (
    <button type="button" {...rest} className={cx(variantClass[variant], small && "btn-sm", block && "w-full", className)}>
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = "primary",
  className,
  children,
  block,
  small,
}: {
  href: string;
  variant?: Variant;
  className?: string;
  children: ReactNode;
  block?: boolean;
  small?: boolean;
}) {
  return (
    <Link href={href} className={cx(variantClass[variant], small && "btn-sm", block && "w-full", className)}>
      {children}
    </Link>
  );
}

export function Panel({ className, children, as: As = "div" }: { className?: string; children: ReactNode; as?: "div" | "section" | "aside" | "article" }) {
  return <As className={cx("panel", className)}>{children}</As>;
}

export function Notice({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: "info" | "warn" | "error" | "ok" | "private";
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  const tones = {
    info: "bg-soft text-ink border-line",
    warn: "bg-warn-soft text-warn border-warn/30",
    error: "bg-danger-soft text-danger border-danger/30",
    ok: "bg-ok-soft text-ok border-ok/30",
    private: "bg-private text-private-ink border-private-line",
  } as const;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("rounded-2xl border px-4 py-3 text-sm leading-relaxed", tones[tone], className)}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? "mt-0.5" : ""}>{children}</div>}
    </div>
  );
}

export function EmotionDot({ emotion, size = 10 }: { emotion: Emotion | null; size?: number }) {
  return <span aria-hidden className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: emotionColor(emotion) }} />;
}

export function EmotionTag({ emotion, className }: { emotion: Emotion | null; className?: string }) {
  return (
    <span className={cx("tag", className)}>
      <EmotionDot emotion={emotion} size={8} />
      {emotionLabel(emotion)}
    </span>
  );
}

/** Feeling chips. Single-select (tap again to clear) or multi-select. Names always visible. */
export function EmotionPicker({
  value,
  onChange,
  multi,
  values,
  onChangeMulti,
  label = "Feeling",
  includeNone,
}: {
  value?: Emotion | null;
  onChange?: (e: Emotion | null) => void;
  multi?: boolean;
  values?: Emotion[];
  onChangeMulti?: (e: Emotion[]) => void;
  label?: string;
  includeNone?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {EMOTIONS.map((e) => {
        const selected = multi ? !!values?.includes(e) : value === e;
        return (
          <button
            key={e}
            type="button"
            aria-pressed={selected}
            onClick={() => {
              if (multi) {
                const cur = values ?? [];
                onChangeMulti?.(selected ? cur.filter((x) => x !== e) : [...cur, e]);
              } else onChange?.(selected ? null : e);
            }}
            className="chip mood"
            style={{ ["--mood" as string]: emotionColor(e) }}
          >
            <EmotionDot emotion={e} size={10} />
            {emotionLabel(e)}
          </button>
        );
      })}
      {includeNone && !multi && (
        <button type="button" aria-pressed={value === null} onClick={() => onChange?.(null)} className="chip mood" style={{ ["--mood" as string]: emotionColor(null) }}>
          <EmotionDot emotion={null} size={10} />
          None
        </button>
      )}
    </div>
  );
}

/**
 * Mood orb (kit v2): the emotion's colour layer rendered with the progressive edge blur and grain at this exact
 * size and pixel density (src/lib/mood). `depth` 1 (light) → 4 (deep); single songs/memories/Drops use the
 * designer's base orb (depth 3), places and groups pass the depth from the depth rule. While it renders, a faint
 * disc in the feeling's colour holds the space (no gradient imitation).
 */
export function Orb({
  emotion,
  depth: depthProp,
  size = 56,
  className,
  alt = "",
}: {
  emotion: Emotion | null;
  depth?: Depth;
  size?: number;
  className?: string;
  alt?: string;
  /** accepted for older call sites; v2 orbs have no per-item variants */
  seed?: string;
}) {
  // no feeling → the whitish depth-1 orb; otherwise the caller's depth (per-song depth from src/lib/mood/intensity)
  const depth: Depth = depthProp ?? (emotion ? ITEM_DEPTH : 1);
  const key = moodKey(emotion);
  const url = useOrbUrl(key, depth, size);
  if (!url) {
    return (
      <span aria-hidden={alt ? undefined : true} role={alt ? "img" : undefined} aria-label={alt || undefined}
        className={cx("orb-ph", className)} style={{ width: size, height: size, ["--ph" as string]: core(key, depth) }} />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} width={size} height={size} className={cx("orb-img", className)} style={{ width: size, height: size }} draggable={false} />;
}

/** Orb inside an SVG (Sound Field, Musical World), centred on (0,0). */
export function SvgOrb({ emotion, depth = ITEM_DEPTH, size }: { emotion: Emotion | null; depth?: Depth; size: number }) {
  const key = moodKey(emotion);
  const url = useOrbUrl(key, depth, size);
  return url ? (
    <image href={url} x={-size / 2} y={-size / 2} width={size} height={size} />
  ) : (
    <circle r={size * 0.435} fill={core(key, depth)} opacity={0.22} />
  );
}

/** Orb sized to its container (covers, heroes). Sizes are bucketed so the render cache stays small. */
function FillOrb({ emotion, depth, ratio = 0.78, max = 320 }: { emotion: Emotion | null; depth: Depth; ratio?: number; max?: number }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    if (!box) return;
    const ro = new ResizeObserver(([e]) => {
      const s = Math.min(e.contentRect.width, e.contentRect.height) * ratio;
      setSize(Math.max(48, Math.min(max, Math.round(s / 16) * 16)));
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, [box, ratio, max]);
  return <div ref={setBox} className="grid h-full w-full place-items-center">{size > 0 && <Orb emotion={emotion} depth={depth} size={size} />}</div>;
}

/**
 * Song / memory / collection thumbnail = mood orb. `depth`: pass memoryDepth / dropDepth (src/lib/mood/intensity) for
 * items with words, or the group depth for collections; without it, the song's own stable shade is used. `preferArtwork` shows the provider's album art instead when one exists (memory detail).
 * `size="fill"` = an orb centred in a quiet panel, sized to the panel.
 */
export function SongArt({
  track,
  seed,
  emotion = null,
  depth: depthProp,
  size = 56,
  className,
  rounded = "rounded-[16px]",
  preferArtwork,
}: {
  track?: Pick<TrackInfo, "title" | "artist" | "artworkUrl"> | null;
  seed?: string;
  emotion?: Emotion | null;
  depth?: Depth;
  size?: number | "fill";
  className?: string;
  rounded?: string;
  preferArtwork?: boolean;
}) {
  // per-song depth when the caller doesn't pass one: the song's own stable shade (no feeling → depth 1, whitish)
  const depth: Depth = depthProp ?? itemDepth(emotion, songKey(track) ?? seed ?? null);
  if (preferArtwork && track?.artworkUrl && size !== "fill") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={track.artworkUrl} alt="" width={size} height={size} className={cx("shrink-0 object-cover", rounded, className)}
        style={{ width: size, height: size }} referrerPolicy="no-referrer" loading="lazy" />
    );
  }
  if (size === "fill") {
    return (
      <div className={cx("h-full w-full bg-soft", rounded, className)}>
        <FillOrb emotion={emotion} depth={depth} />
      </div>
    );
  }
  return <Orb emotion={emotion} depth={depth} size={size} className={className} />;
}

/** Resolves a stored photo path to a displayable URL (signed URL in live mode, object URL in demo). */
export function PhotoImg({
  path,
  resolve,
  alt,
  className,
}: {
  path: string | null;
  resolve: (p: string) => Promise<string | null>;
  alt: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setUrl(null);
    setFailed(false);
    if (!path) return;
    resolve(path)
      .then((u) => live && (u ? setUrl(u) : setFailed(true)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [path, resolve]);
  if (!path) return null;
  if (failed) return <p className="meta">The photo couldn&apos;t be loaded.</p>;
  if (!url) return <div className={cx("animate-pulse bg-soft2", className)} aria-label="Loading photo" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className={className} />;
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2 whitespace-nowrap text-[24px] font-[770] tracking-[-0.075em] text-ink">
      <svg viewBox="0 0 36 36" aria-hidden className="h-[27px] w-[27px]">
        <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M5 19h7l3-7 5 13 4-9 3 3h4" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="18" cy="18" r="2" fill="currentColor" />
      </svg>
      {!compact && (
        <span>
          soundscape<span className="text-accent">.</span>
        </span>
      )}
    </span>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-muted">
      <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-accent/25 border-t-accent" />
      {label}
    </span>
  );
}

export function ExternalIcon() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M11 4h5v5M16 4l-7 7M14 11v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
    </svg>
  );
}

const ICONS = {
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>,
  pin: <><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  wave: <path d="M3 12h3l3-6 3 12 3-13 3 7h3" />,
  archive: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  share: <path d="M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8" />,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3" /></>,
  music: <path d="M9 18V5l11-2v13M9 18c0 2-5 3-5 0s5-4 5 0m11-2c0 2-5 3-5 0s5-4 5 0" />,
  plus: <path d="M12 5v14M5 12h14" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  check: <path d="m5 12 4 4L19 6" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  back: <path d="M15 5 8 12l7 7" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  note: <><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4Z" />,
  trash: <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />,
  map: <path d="m9 4-6 2.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13.5m6-11V20" />,
  more: <><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  locate: <><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /><circle cx="12" cy="12" r="7.5" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4Z" /><circle cx="12" cy="13" r="3.5" /></>,
  flag: <path d="M5 21V4m0 0h11l-2 4 2 4H5" />,
  refresh: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  download: <path d="M12 3v12m-5-5 5 5 5-5M5 21h14" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
  moon: <path d="M20.5 15.5A9 9 0 0 1 8.5 3.5 9.1 9.1 0 1 0 20.5 15.5Z" />,
  auto: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  album: <><rect x="3" y="4" width="13" height="16" rx="2" /><path d="M16 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-3" /><circle cx="9.5" cy="12" r="3" /></>,
  sparkle: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />,
  trophy: <path d="M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H4.5v1.5A3.5 3.5 0 0 0 8 11m8-5h3.5v1.5A3.5 3.5 0 0 1 16 11m-4 2v4m-3.5 3h7l-.8-3h-5.4l-.8 3Z" />,
  coin: <><circle cx="12" cy="12" r="8.5" /><path d="M14.6 9.2a3.2 3.2 0 1 0 0 5.6" /></>,
  gift: <><rect x="4" y="9" width="16" height="11" rx="1.5" /><path d="M3 9h18v-3H3v3Zm9-3v14m0-14c-1.5-3-5-3-5-1s3 1 5 1Zm0 0c1.5-3 5-3 5-1s-3 1-5 1Z" /></>,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className = "h-5 w-5", strokeWidth = 1.7 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name]}
    </svg>
  );
}

export function PageIntro({ eyebrow, title, subtitle, action }: { eyebrow?: string; title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <section className="mb-6 mt-2 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-[760px]">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="mt-2 text-[28px] sm:text-[36px] lg:text-[40px]">{title}</h1>
        {subtitle && <p className="mt-2.5 max-w-[560px] text-[15px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {action && <div className="hidden sm:block">{action}</div>}
    </section>
  );
}

export function SectionTitle({ children, aside, id }: { children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 mt-8 flex items-end justify-between gap-3">
      <h2 id={id} className="text-[20px]">{children}</h2>
      {aside && <div className="meta text-right">{aside}</div>}
    </div>
  );
}

export function Empty({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-2xl border border-dashed border-line px-4 py-7 text-center text-[14px] text-muted", className)}>{children}</div>;
}

export function BackButton({ onClick, label = "Back" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="-ml-2 mb-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium text-muted hover:text-ink">
      <Icon name="back" className="h-4 w-4" /> {label}
    </button>
  );
}

export function emotionName(e: Emotion | null) {
  return emotionLabel(e);
}
