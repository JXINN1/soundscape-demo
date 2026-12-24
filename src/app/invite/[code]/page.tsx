"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { useAcceptInvite } from "@/components/growth/InviteCard";
import { INVITE_REWARD } from "@/lib/discovery/contributors";
import { ButtonLink, Icon, Notice, PageIntro, Spinner } from "@/components/ui";

/** Landing for a friend's invite link. Signing up happens on the sign-in screen (this URL is kept), then the invite is applied here. */
export default function InvitePage() {
  const params = useParams<{ code: string }>();
  const code = typeof params?.code === "string" ? params.code.slice(0, 16) : null;
  const { status, message } = useAcceptInvite(code);
  return (
    <AppShell wide={false}>
      <PageIntro eyebrow="Invite" title="Welcome to Soundscape" subtitle="Keep the songs of your places — and leave some for the people who pass by." />
      {status === "working" || status === "idle" ? (
        <Spinner label="Applying your invite…" />
      ) : status === "accepted" ? (
        <div className="invite-welcome" role="status">
          <Icon name="gift" className="h-7 w-7" />
          <div>
            <b className="block text-[17px]">Invite applied.</b>
            <p className="text-[14px]">Save your first memory and you and your friend each get <b>+{INVITE_REWARD} C</b> — {INVITE_REWARD} bonus song recognitions.</p>
          </div>
        </div>
      ) : status === "already_invited" ? (
        <Notice tone="info">You&apos;ve already joined with an invite — one per account.</Notice>
      ) : status === "own_code" ? (
        <Notice tone="info">That&apos;s your own invite link. Share it with a friend from the ranking page.</Notice>
      ) : status === "not_new" ? (
        <Notice tone="info">Invites are for new accounts. You can still invite friends with your own link.</Notice>
      ) : status === "unknown_code" ? (
        <Notice tone="error">This invite link isn&apos;t valid. Ask your friend to share it again.</Notice>
      ) : (
        <Notice tone="error">{message ?? "Couldn't use this invite."}</Notice>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        <ButtonLink href="/capture">Save my first memory</ButtonLink>
        <ButtonLink href="/explore" variant="secondary">Explore the map</ButtonLink>
      </div>
    </AppShell>
  );
}
