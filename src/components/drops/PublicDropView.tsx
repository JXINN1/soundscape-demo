"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { entriesOf, placeRouteId } from "@/lib/discovery/entries";
import type { PublicDrop } from "@/lib/domain/types";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { usePickup } from "../field/PickupContext";
import { goBack } from "../field/scrollMemory";
import { TrackList } from "../tracks/TrackList";
import { BackButton, Button, ButtonLink, cx, Icon, Notice, Panel, Spinner } from "../ui";
import { DropBody } from "./DropParts";
import { PickupSheet, ReportSheet, ShareSheet } from "./DropSheets";

/**
 * Public Drop page (/drop/[id]). Works signed-out and on any device in live mode. Shows only field-visible Drops
 * (the owner additionally sees their own withdrawn / legacy outside-field Drops to review or withdraw them).
 * Mobile: the primary Pick up action sits in a safe-area sticky footer above the player; rows keep their own actions.
 */
export function PublicDropView({ id }: { id: string }) {
  const { repo, log, toast, mode } = useApp();
  const pickup = usePickup();
  const router = useRouter();
  const sp = useSearchParams();
  const itemParam = sp.get("item");
  const [drop, setDrop] = useState<PublicDrop | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [chooser, setChooser] = useState(false);
  const [share, setShare] = useState(false);
  const [report, setReport] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [busy, setBusy] = useState(false);
  const logged = useRef(false);

  const load = async () => {
    if (!repo) return;
    setError(null);
    try {
      setDrop(await repo.getDrop(id));
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "Couldn't load this Drop.");
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, id]);

  useEffect(() => {
    if (drop && !logged.current) {
      logged.current = true;
      const external = typeof document !== "undefined" && document.referrer && !document.referrer.startsWith(window.location.origin);
      log(external || !document.referrer ? "share_link_opened" : "drop_opened", { from: "public_page", source: drop.contentSource });
    }
  }, [drop, log]);

  const entries = useMemo(() => (drop ? entriesOf([drop]) : []), [drop]);
  const selectedKey = drop && itemParam != null ? `${drop.id}:${itemParam}` : null;

  // In a playlist, bring the chosen song into view (only if it is off-screen).
  useEffect(() => {
    if (!selectedKey || entries.length < 2) return;
    requestAnimationFrame(() => {
      const el = document.querySelector(".track-row.is-selected");
      const b = el?.getBoundingClientRect();
      if (el && b && (b.top < 0 || b.bottom > window.innerHeight - 90)) el.scrollIntoView({ block: "center" });
    });
  }, [selectedKey, entries.length]);

  const withdraw = async () => {
    if (!repo || !drop) return;
    setBusy(true);
    try {
      await repo.withdrawDrop(drop.id);
      log("drop_withdrawn", { kind: drop.kind });
      toast("Drop withdrawn. Your private memory is unchanged.");
      await load();
      setConfirmWithdraw(false);
    } catch (e) {
      toast(e instanceof RepoError ? e.message : "The Drop was not withdrawn.");
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <Notice tone="error" title="Couldn't load this Drop" className="mt-4">
        {error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Try again</button>
      </Notice>
    );
  }
  if (drop === undefined) return <div className="py-20 text-center"><Spinner label="Opening this Drop…" /></div>;
  if (drop === null) {
    return (
      <Panel className="mt-6 grid gap-3 p-6">
        <h1 className="text-[30px]">This Drop isn&apos;t available.</h1>
        <p className="text-muted">
          It may have been withdrawn by the person who left it, hidden after reports, it isn&apos;t part of the KAIST Shared Field, or the link is incomplete.
          {mode === "demo" && " In demo mode, listeners' Drops exist only in the browser where they were published."}
        </p>
        <ButtonLink href="/explore">Explore the KAIST Shared Field</ButtonLink>
      </Panel>
    );
  }

  const withdrawn = drop.status === "withdrawn";
  const available = !withdrawn && drop.inField;
  const saved = pickup.savedSet(drop);
  const positions = drop.items.length ? drop.items.map((i) => i.position) : [-1];
  const savedCount = positions.filter((p) => saved.has(p)).length;
  const allSaved = savedCount === positions.length;
  const single = positions.length === 1;
  const state = single ? pickup.rowState(drop.id, positions[0]) : null;
  const placeHref = `/explore/places/${encodeURIComponent(placeRouteId(drop.place))}`;

  const primary = () => {
    if (!available) return;
    if (single) {
      if (allSaved) pickup.reflect(drop, positions[0]);
      else void pickup.pickUp(drop, positions[0] >= 0 ? positions : []);
    } else setChooser(true);
  };

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <BackButton onClick={() => goBack(router)} />
        {drop.inField && (
          <Link href={placeHref} className="meta inline-flex min-h-11 items-center gap-1 font-semibold underline-offset-2 hover:underline">
            <Icon name="pin" className="h-4 w-4" /> {drop.place.name.replace(/ · KAIST$/, "")}
          </Link>
        )}
      </div>
      {withdrawn && <Notice tone="warn" title="You withdrew this Drop">It no longer appears on the shared field and the public link shows nothing. People who picked it up keep their own copies.</Notice>}
      {!withdrawn && !drop.inField && drop.isOwn && (
        <Notice tone="warn" title="Only you can see this Drop">
          It was published outside the KAIST Shared Field, before sharing was limited to the beta field. It&apos;s kept for your history but no one else can open or pick it up. You can withdraw it below.
        </Notice>
      )}
      <Panel className="grid gap-4 p-5 sm:p-7">
        <DropBody drop={drop} headingLevel={1} hideTracks />
        {drop.items.length > 0 && (
          <section aria-label="Songs" className="grid gap-1">
            <TrackList entries={entries} label={`Songs in ${drop.title}`} selectedKey={entries.length > 1 ? selectedKey : null} hidePlace showNote={false} from="drop_page" />
          </section>
        )}
        {drop.items.length === 0 && <p className="meta">The person who left this didn&apos;t know the song. You can keep the moment and identify it later.</p>}

        {available && (
          <div className="drop-actions">
            <Button block onClick={primary} className={cx("max-lg:!hidden", allSaved && "btn-saved")} disabled={state === "saving"} aria-busy={state === "saving"}>
              {state === "saving" ? (
                "Saving…"
              ) : allSaved ? (
                <><Icon name="check" className="h-4 w-4" /> In your Archive{single ? " · add a note" : ""}</>
              ) : single ? (
                <>Pick up {drop.items.length ? "this song" : "this moment"} <Icon name="arrow" className="h-4 w-4" /></>
              ) : (
                <>Pick up songs · {savedCount > 0 ? `${positions.length - savedCount} of ${positions.length} left` : `${positions.length} songs`}</>
              )}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setShare(true)}><Icon name="share" className="h-4 w-4" /> Share</Button>
              <ButtonLink variant="secondary" href={drop.inField ? placeHref : "/explore"}>More at this place</ButtonLink>
            </div>
          </div>
        )}
        <p className="meta">No sign-up needed to listen or pick up. Picking up creates a private guest archive on this device.</p>
      </Panel>

      {drop.isOwn && !withdrawn && (
        <Panel className="grid gap-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <b>This is your Drop</b>
            <span className="tag">{drop.inField ? "Public" : "Only you"}</span>
          </div>
          {!confirmWithdraw ? (
            <Button variant="danger" onClick={() => setConfirmWithdraw(true)}>Withdraw this public Drop</Button>
          ) : (
            <div className="grid gap-2">
              <p className="text-[14px]">Withdraw it from the shared field? Its public story and photo will be removed from discovery. Your private memory stays.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirmWithdraw(false)} disabled={busy}>Keep it</Button>
                <Button variant="danger" onClick={withdraw} disabled={busy}>{busy ? "Withdrawing…" : "Withdraw"}</Button>
              </div>
            </div>
          )}
        </Panel>
      )}
      {!drop.isOwn && drop.contentSource === "community" && available && (
        <button type="button" onClick={() => setReport(true)} className="meta inline-flex min-h-11 items-center gap-1 justify-self-start underline-offset-2 hover:underline">
          <Icon name="flag" className="h-3.5 w-3.5" /> Report this Drop
        </button>
      )}
      <p className="meta">
        Listening uses the official Spotify player inside Soundscape (availability depends on your account, region and browser) or opens Spotify. <Link href="/explore" className="underline">What is Soundscape?</Link>
      </p>

      {available && (
        <div className="drop-sticky lg:hidden" role="region" aria-label="Pick up">
          <Button block onClick={primary} disabled={state === "saving"} aria-busy={state === "saving"} className={cx("!min-h-12", allSaved && "btn-saved")}>
            {state === "saving" ? "Saving…" : allSaved ? <><Icon name="check" className="h-4 w-4" /> In your Archive</> : single ? "Pick up" : `Pick up songs (${positions.length - savedCount})`}
          </Button>
        </div>
      )}

      <PickupSheet drop={drop} open={chooser} onClose={() => setChooser(false)} />
      <ShareSheet drop={drop} open={share} onClose={() => setShare(false)} />
      <ReportSheet drop={drop} open={report} onClose={() => setReport(false)} />
    </div>
  );
}
