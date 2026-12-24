"use client";

import { useEffect, useState } from "react";
import type { InviteInfo } from "@/lib/discovery/contributors";
import { RepoError } from "@/lib/repo/types";
import { shareLink } from "@/lib/share";
import { useApp } from "../AppProvider";
import { Button, cx, Icon } from "../ui";

export const inviteUrl = (code: string) => `${typeof window === "undefined" ? "" : window.location.origin}/invite/${code}`;

/**
 * Invite a friend: when they sign up with your link and save their first memory, you both get bonus-recognition
 * credits. The link carries an opaque code — never your ID, name or Archive.
 */
export function InviteCard({ compact = false }: { compact?: boolean }) {
  const { repo, account, toast, log } = useApp();
  const [info, setInfo] = useState<InviteInfo | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!repo) return;
    let live = true;
    repo.inviteInfo().then((i) => live && setInfo(i)).catch(() => live && setInfo(null));
    return () => {
      live = false;
    };
  }, [repo, account?.userId]);
  if (info === null) return null; // no study account / feature not available
  const share = async () => {
    if (!info) return;
    setBusy(true);
    const url = inviteUrl(info.code);
    const r = await shareLink({ title: "Soundscape", text: `Leave songs at places with me on Soundscape — we both get ${info.rewardCredits} bonus song recognitions.`, url });
    setBusy(false);
    log("share_link_opened", { kind: "invite", outcome: r });
    if (r === "copied") toast("Invite link copied.");
    else if (r === "failed") toast(`Copy this link: ${url}`);
  };
  return (
    <section className={cx("invite-card", compact && "is-compact")} aria-labelledby="invite-h">
      <div className="flex items-start gap-3">
        <span className="invite-icon" aria-hidden><Icon name="gift" className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <h2 id="invite-h" className="text-[16px] font-semibold tracking-[-0.01em]">Invite a friend</h2>
          <p className="text-[12.5px] text-muted">
            When they join with your link and save their first memory, you <b>both get +{info?.rewardCredits ?? 2} C</b>.
          </p>
        </div>
      </div>
      {info ? (
        <>
          <div className="invite-link mono" aria-label="Your invite link">{inviteUrl(info.code).replace(/^https?:\/\//, "")}</div>
          <div className="flex flex-wrap items-center gap-2">
            <Button small onClick={() => void share()} disabled={busy}><Icon name="share" className="h-4 w-4" /> Share invite</Button>
            <span className="mono text-[12px] text-muted">{info.joined} joined · {info.rewarded} rewarded{info.rewarded >= info.maxRewarded ? " (max)" : ""}</span>
          </div>
          {info.source === "preview" && <p className="meta">Preview: invites work between the accounts created in this browser.</p>}
        </>
      ) : (
        <p className="meta">Loading your link…</p>
      )}
    </section>
  );
}

/** Accept the invite in the URL once the listener is signed in. */
export function useAcceptInvite(code: string | null) {
  const { repo, account, refresh } = useApp();
  const [status, setStatus] = useState<"idle" | "working" | "accepted" | "unknown_code" | "own_code" | "already_invited" | "not_new" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!repo || !account || !code) return;
    let live = true;
    setStatus("working");
    repo.acceptInvite(code)
      .then((s) => {
        if (!live) return;
        setStatus(s);
        if (s === "accepted") void refresh();
      })
      .catch((e) => {
        if (!live) return;
        setStatus("error");
        setMessage(e instanceof RepoError ? e.message : "Couldn't use this invite.");
      });
    return () => {
      live = false;
    };
  }, [repo, account, code, refresh]);
  return { status, message };
}
