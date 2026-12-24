import { previewBoard, previewWalletStart, type BoardPeriod, type ContributorBoard, type CreditWallet } from "@/lib/discovery/contributors";
import { RepoError } from "./types";

/**
 * Sample ranking switch for the live site (e.g. for a presentation). With NEXT_PUBLIC_RANKING_SAMPLE=1 the live app
 * shows the labelled preview board ("Preview data · sample contributors") instead of calling field_contributor_board.
 * Remove the variable (and redeploy) to show real data. Wallet + simulated redemptions stay in this browser only.
 */
export const RANKING_SAMPLE = process.env.NEXT_PUBLIC_RANKING_SAMPLE === "1";

const key = (account: string) => `soundscape.sample.credits:${account}`;

function read(account: string, now: Date): CreditWallet {
  try {
    const raw = globalThis.localStorage?.getItem(key(account));
    if (raw) {
      const w = JSON.parse(raw) as CreditWallet;
      return { ...w, bonusRemaining: w.bonusRemaining ?? 0, settlement: "preview" };
    }
  } catch {
    /* unreadable or unavailable: start again */
  }
  return previewWalletStart(now);
}

export function sampleBoard(period: BoardPeriod, account: string, name: string, now = new Date()): ContributorBoard {
  return previewBoard(period, name, read(account, now), now);
}

/** Simulated only: no recognition request, quota or payment changes. */
export function sampleRedeem(account: string, credits: number, label: string, now = new Date()): CreditWallet {
  const w = read(account, now);
  if (!Number.isInteger(credits) || credits <= 0) throw new RepoError("invalid_amount", "Choose a reward first.");
  if (credits > w.balance) throw new RepoError("insufficient_credits", "Not enough credits for this reward.");
  const next: CreditWallet = {
    ...w,
    balance: w.balance - credits,
    bonusRemaining: (w.bonusRemaining ?? 0) + credits,
    history: [{ id: crypto.randomUUID(), at: now.toISOString(), kind: "redeemed", credits: -credits, label: `${label} · preview, not applied` }, ...w.history],
  };
  try {
    globalThis.localStorage?.setItem(key(account), JSON.stringify(next));
  } catch {
    /* private mode: the change lasts for this view only */
  }
  return next;
}
