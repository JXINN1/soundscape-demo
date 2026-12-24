"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppearanceControl, AppShell } from "@/components/AppShell";
import { useApp } from "@/components/AppProvider";
import { InviteCard } from "@/components/growth/InviteCard";
import { Button, ButtonLink, cx, Icon, Notice, PageIntro, Panel, SectionTitle } from "@/components/ui";
import type { Collection, RecognitionStatus } from "@/lib/domain/types";
import { RepoError, type AccountInfo } from "@/lib/repo/types";

export default function SettingsPage() {
  return (
    <AppShell wide={false}>
      <Settings />
    </AppShell>
  );
}

function Settings() {
  const { mode, config, collection, setCollection, repo, sessionId, refresh, status, log, hasSession, account: studyAccount, signOut } = useApp();
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [recog, setRecog] = useState<RecognitionStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  useEffect(() => {
    if (!repo) return;
    repo.account().then(setAccount).catch(() => setAccount(null));
    repo.recognitionStatus().then(setRecog).catch(() => setRecog(null));
  }, [repo, hasSession]);

  const run = async (key: string, fn: () => Promise<void>, ok: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: "ok", text: ok });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RepoError ? e.message : "That didn't work. Try again." });
    } finally {
      setBusy(null);
    }
  };

  const exportEvents = async () => {
    if (!repo) return;
    setBusy("export");
    try {
      const events = await repo.listEvents(sessionId);
      const payload = { exportedAt: new Date().toISOString(), appMode: mode, sessionId, count: events.length, events };
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `soundscape-events-${sessionId.slice(5, 13)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMsg({ tone: "ok", text: `Exported ${events.length} events from this session.` });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof RepoError ? e.message : "Export failed." });
    } finally {
      setBusy(null);
    }
  };

  const ready = status.kind === "ready" && !!repo;
  const options: { id: Collection; title: string; body: string }[] = [
    { id: "personal", title: "My Archive (default)", body: "Your captures and everything you pick up from the KAIST Shared Field. Every visit starts here." },
    { id: "sample", title: "Legacy sample collection", body: "Fictional memories from earlier test versions, kept for research comparison only. Not shown in ordinary navigation and never mixed into the shared field." },
  ];

  return (
    <div className="pb-10">
      <PageIntro eyebrow="Settings" title="You, your archive, your privacy." />
      {msg && <Notice tone={msg.tone === "ok" ? "ok" : "error"} className="mb-3">{msg.text}</Notice>}

      <SectionTitle>Appearance</SectionTitle>
      <Panel className="grid gap-3 p-5">
        <AppearanceControl />
        <p className="meta">Auto follows this device&apos;s local clock: Daylight 06:00–17:59, Nighttime 18:00–05:59. It&apos;s a time rule — not sunrise or weather. Your choice is remembered on this device.</p>
      </Panel>

      <SectionTitle id="account">Account</SectionTitle>
      <Panel className="grid gap-3 p-5 text-[14px] leading-relaxed">
        {studyAccount ? (
          <>
            <p>Signed in as <b className="mono">{studyAccount.username}</b>. Your memories, Drops and pickups belong to this account{mode === "demo" ? " (Preview: stored only in this browser)" : " — sign in with the same ID and password on another device to open them"}.</p>
            <p className="meta">There&apos;s no password reset in this study. Keep your ID and password somewhere safe.</p>
            {!confirmSignOut ? (
              <Button variant="ghost" className="justify-self-start" onClick={() => setConfirmSignOut(true)}>Sign out</Button>
            ) : (
              <Notice tone="warn" title="Sign out?">
                Your Archive stays in your account; sign in again with your ID and password to open it.
                <div className="mt-2 flex gap-2">
                  <Button small variant="danger" disabled={busy !== null} onClick={() => run("signout", async () => { setConfirmSignOut(false); await signOut(); }, "Signed out.")}>Sign out</Button>
                  <Button small variant="ghost" onClick={() => setConfirmSignOut(false)}>Cancel</Button>
                </div>
              </Notice>
            )}
          </>
        ) : (
          <p>Not signed in.</p>
        )}
        {recog && (
          <p className="meta">Song recognition this month: {recog.monthlyUsed} of {recog.monthlyCap} · today {recog.dailyUsed} of {recog.dailyCap}{recog.bonusRemaining ? ` · ${recog.bonusRemaining} bonus from credits` : ""}{recog.globalAvailable ? "" : " · paused (beta budget used up)"}. Choosing a song yourself is always free.</p>
        )}
      </Panel>

      <SectionTitle id="share">Friends & extras</SectionTitle>
      <div className="grid gap-3">
        <InviteCard />
        <Panel className="flex flex-wrap gap-2 p-4">
          <ButtonLink href="/wrapped" variant="secondary" small><Icon name="sparkle" className="h-4 w-4" /> Soundscape Wrapped</ButtonLink>
          <ButtonLink href="/explore/contributors" variant="secondary" small><Icon name="trophy" className="h-4 w-4" /> Credits & ranking</ButtonLink>
          <ButtonLink href="/products" variant="secondary" small><Icon name="gift" className="h-4 w-4" /> Keepsakes</ButtonLink>
          <ButtonLink href="/partners" variant="secondary" small><Icon name="map" className="h-4 w-4" /> Soundscape for places</ButtonLink>
        </Panel>
      </div>

      <SectionTitle id="field">KAIST Shared Field</SectionTitle>
      <Panel className="grid gap-2 p-5 text-[14px] leading-relaxed">
        <p>Soundscape&apos;s public map is one beta field: <b>KAIST</b>. You can browse, listen and pick up from anywhere — no location needed.</p>
        <ul className="ml-5 list-disc text-muted">
          <li>Private memories can be saved anywhere in the world. Public Drops can be left at any point inside the KAIST beta service area (an app-defined area, not the official campus boundary).</li>
          <li><b>Soundscape Picks</b> are 50 real songs curated for 10 campus places to start the field. They are editorial suggestions — not anyone&apos;s visit, and they never count as listener activity.</li>
          <li>Lists like Trending or Most played count only real actions in Soundscape: different listeners&apos; pickups, and play starts reported by the official Spotify player.</li>
          {mode === "demo" && <li>Demo mode: the field&apos;s picks are built in, and every pickup, play and Drop stays in this browser only.</li>}
        </ul>
      </Panel>

      <SectionTitle id="privacy">Privacy</SectionTitle>
      <Panel className="grid gap-2 p-5 text-[14px] leading-relaxed">
        <p>New memories are <b>private by default</b>. Nothing is shared unless you publish a Drop and choose its public fields.</p>
        <ul className="ml-5 list-disc text-muted">
          <li>Public Drops show a public place (a beta venue, or coordinates rounded to about 100 m) — never your exact capture position or live location.</li>
          <li>Private notes and photos are never published automatically. Photos are re-encoded on your device, which removes embedded location data.</li>
          <li>Song detection sends a short clip only to identify the song; Soundscape doesn&apos;t keep recordings.</li>
          <li>Location is requested only when you tap it, never tracked in the background. Browsing works without it.</li>
          <li>You can withdraw any Drop. People who picked it up keep their own copy of the song and their own writing.</li>
          <li>Search covers only public field content (songs, places, public messages, moods) — never private notes, photos or reflections.</li>
          <li>Listening stats use a random visitor id that changes every day; no account, no fingerprinting.</li>
        </ul>
      </Panel>

      {config.testTools && (
        <>
          <SectionTitle id="collection">Archive view (research)</SectionTitle>
          <p className="meta -mt-1 mb-3">For moderated sessions only. The choice isn&apos;t remembered — the app always opens on your own Archive.</p>
          <div role="radiogroup" aria-label="Archive view" className="grid gap-2.5">
            {options.map((o) => (
              <button key={o.id} type="button" role="radio" aria-checked={collection === o.id} disabled={!ready} onClick={() => setCollection(o.id)}
                className={cx("panel flex items-start gap-3 p-4 text-left", collection === o.id && "!border-[var(--accent)]")}>
                <span className={cx("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2", collection === o.id ? "border-[var(--accent)]" : "border-line")}>
                  {collection === o.id && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
                </span>
                <span><b className="block text-[15px]">{o.title}</b><span className="meta">{o.body}</span></span>
              </button>
            ))}
          </div>

          <SectionTitle>Research tools</SectionTitle>
          <p className="meta -mt-1 mb-3">For moderated test sessions. Actions affect only this participant&apos;s data.</p>
          <div className="grid gap-2.5">
            <Link href="/songs" className="panel flex min-h-14 items-center gap-3 px-4 py-3">
              <Icon name="list" className="h-5 w-5 text-accent" />
              <span className="flex-1"><b className="block text-[15px]">Plain song list</b><span className="meta">The same collection as a conventional list, for comparison</span></span>
              <Icon name="chevron" className="h-5 w-5 text-muted" />
            </Link>
            <Link href="/lab/mood" className="panel flex min-h-14 items-center gap-3 px-4 py-3">
              <Icon name="sparkle" className="h-5 w-5 text-accent" />
              <span className="flex-1"><b className="block text-[15px]">Mood kit review</b><span className="meta">Orb sheet and album examples drawn by the app, for checking against the design kit</span></span>
              <Icon name="chevron" className="h-5 w-5 text-muted" />
            </Link>
            <Panel className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <b className="text-[15px]">Legacy sample collection</b>
                <p className="meta">Restore the fictional sample memories and remove sample playlists. Your Archive is never touched.</p>
              </div>
              {!confirmReset ? (
                <Button variant="danger" small disabled={!ready || busy !== null} onClick={() => setConfirmReset(true)}>Reset sample data…</Button>
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  <Button variant="danger" small disabled={busy !== null}
                    onClick={() => run("reset", async () => { await repo!.resetSampleCollection(); setConfirmReset(false); await refresh(); }, "Sample collection reset. My memories were not touched.")}>Yes, reset sample</Button>
                  <Button variant="ghost" small onClick={() => setConfirmReset(false)}>Cancel</Button>
                </span>
              )}
            </Panel>
            <Panel className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <b className="text-[15px]">Session events</b>
                <p className="meta truncate">Session {sessionId || "—"} · {mode} mode</p>
              </div>
              <Button variant="secondary" small disabled={!ready || busy !== null} onClick={exportEvents}>Export JSON</Button>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
