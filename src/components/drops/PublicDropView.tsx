"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PublicDrop } from "@/lib/domain/types";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { BackButton, Button, ButtonLink, Icon, Notice, Panel, Spinner } from "../ui";
import { DropBody } from "./DropParts";
import { PickupSheet, ReportSheet, ShareSheet } from "./DropSheets";

/** Public Drop page (/drop/[id]). Works signed-out and on any device in live mode. */
export function PublicDropView({ id }: { id: string }) {
  const { repo, log, toast, mode } = useApp();
  const router = useRouter();
  const [drop, setDrop] = useState<PublicDrop | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pickup, setPickup] = useState(false);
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
      log(external || !document.referrer ? "share_link_opened" : "drop_opened", { from: "public_page", origin: drop.origin });
    }
  }, [drop, log]);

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
          It may have been withdrawn by the person who left it, hidden after reports, or the link is incomplete.
          {mode === "demo" && " In demo mode, Drops exist only in the browser where they were published."}
        </p>
        <ButtonLink href="/explore">Explore nearby sounds</ButtonLink>
      </Panel>
    );
  }

  const withdrawn = drop.status === "withdrawn";
  return (
    <div className="grid gap-4">
      <BackButton onClick={() => (window.history.length > 1 ? router.back() : router.push("/explore"))} />
      {withdrawn && <Notice tone="warn" title="You withdrew this Drop">It no longer appears on the shared field and the public link shows nothing. People who picked it up keep their own copies.</Notice>}
      <Panel className="grid gap-4 p-5 sm:p-7">
        <DropBody drop={drop} headingLevel={1} />
        {!withdrawn && (
          <>
            <Button block onClick={() => setPickup(true)}>
              Pick up this {drop.kind === "playlist" ? "playlist" : "moment"} <Icon name="arrow" className="h-4 w-4" />
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setShare(true)}><Icon name="share" className="h-4 w-4" /> Share</Button>
              <ButtonLink variant="secondary" href="/explore">Explore nearby</ButtonLink>
            </div>
          </>
        )}
        <p className="meta">No sign-up needed to listen or pick up. Picking up creates a private guest archive on this device.</p>
      </Panel>

      {drop.isOwn && !withdrawn && (
        <Panel className="grid gap-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <b>This is your Drop</b>
            <span className="tag">Public</span>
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
      {!drop.isOwn && drop.origin !== "sample" && !withdrawn && (
        <button type="button" onClick={() => setReport(true)} className="meta inline-flex items-center gap-1 justify-self-start underline-offset-2 hover:underline">
          <Icon name="flag" className="h-3.5 w-3.5" /> Report this Drop
        </button>
      )}
      <p className="meta">
        Soundscape is a music discovery field, not a streaming service. Listening links open external services. <Link href="/explore" className="underline">What is Soundscape?</Link>
      </p>

      <PickupSheet drop={drop} open={pickup} onClose={() => setPickup(false)} />
      <ShareSheet drop={drop} open={share} onClose={() => setShare(false)} />
      <ReportSheet drop={drop} open={report} onClose={() => setReport(false)} />
    </div>
  );
}
