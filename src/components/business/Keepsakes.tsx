"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { KEEPSAKES, PARTNER_OFFERS, type Offer, type WaitlistProduct, type WaitlistState } from "@/lib/business/catalog";
import type { MoodKey } from "@/lib/mood/rules";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { Sheet } from "../Sheet";
import { Button, cx, Icon } from "../ui";
import { AlbumBookPreview, FeaturedPickPreview, InsightsReport, NFC_FORMS, NfcFormArt, NfcTagStudio, type AlbumPreviewData, type NfcForm } from "./Previews";

/** Waitlist state (real in live mode; this browser only in the demo). */
export function useWaitlist() {
  const { repo, account } = useApp();
  const [state, setState] = useState<WaitlistState | null>(null);
  useEffect(() => {
    if (!repo) return;
    let live = true;
    repo.waitlist().then((s) => live && setState(s)).catch(() => live && setState({ counts: {}, mine: {}, source: "live" }));
    return () => {
      live = false;
    };
  }, [repo, account?.userId]);
  return { state, setState };
}

/* ---------- contact details ---------- */

export interface Contact { name: string; contact: string; note: string }
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const PHONE = /^\+?[0-9][0-9\s-]{7,18}$/;

/** Returns an error message, or null when the details can be used to reach the person. */
export function validateContact(c: Pick<Contact, "name" | "contact">): string | null {
  if (c.name.trim().length < 2) return "Enter a name (at least 2 characters).";
  if (c.name.trim().length > 60) return "Keep the name under 60 characters.";
  const v = c.contact.trim();
  if (!EMAIL.test(v) && !PHONE.test(v)) return "Enter an email address or a phone number we can reach.";
  return null;
}

function ContactFields({ value, onChange, partner, noteLabel }: { value: Contact; onChange: (c: Contact) => void; partner?: boolean; noteLabel?: string }) {
  const id = useId();
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-n`} className="text-[13px] font-semibold">{partner ? "Company or place name" : "Your name"}</label>
        <input id={`${id}-n`} className="input" value={value.name} maxLength={60} autoComplete={partner ? "organization" : "name"}
          placeholder={partner ? "e.g. Café Lumen" : "e.g. Jiwoo Kim"} onChange={(e) => onChange({ ...value, name: e.target.value })} />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-c`} className="text-[13px] font-semibold">Email or phone</label>
        <input id={`${id}-c`} className="input" value={value.contact} maxLength={120} inputMode="email" autoComplete="email"
          placeholder="name@example.com or 010-1234-5678" onChange={(e) => onChange({ ...value, contact: e.target.value })} />
      </div>
      {noteLabel && (
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-x`} className="text-[13px] font-semibold">{noteLabel} <span className="font-normal text-muted">(optional)</span></label>
          <input id={`${id}-x`} className="input" value={value.note} maxLength={120} onChange={(e) => onChange({ ...value, note: e.target.value })} />
        </div>
      )}
    </div>
  );
}

/* ---------- confirm ---------- */

function ConfirmSheet({ open, title, body, yes, onYes, onNo, busy }: { open: boolean; title: string; body: string; yes: string; onYes: () => void; onNo: () => void; busy: boolean }) {
  return (
    <Sheet open={open} onClose={onNo} label={title}>
      <div className="grid gap-4">
        <h2 className="text-[22px]">{title}</h2>
        <p className="text-[14px] text-muted">{body}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="secondary" onClick={onNo} disabled={busy}>Keep it</Button>
          <Button variant="danger" onClick={onYes} disabled={busy}>{busy ? "Cancelling…" : yes}</Button>
        </div>
      </div>
    </Sheet>
  );
}

/* ---------- offer card + order sheet ---------- */

const COPY: Record<WaitlistProduct, { cta: string; joined: string; submit: string; done: string; cancel: string; cancelBody: string; preorder: boolean }> = {
  printed_album: { cta: "Pre-order", joined: "You're on the waitlist", submit: "Place pre-order", done: "Pre-order received", cancel: "Cancel pre-order", cancelBody: "Your pre-order and contact details will be removed. You can pre-order again any time.", preorder: true },
  nfc_tag: { cta: "Join the waitlist", joined: "You're on the waitlist", submit: "Join the waitlist", done: "You're on the waitlist", cancel: "Leave waitlist", cancelBody: "You'll be removed from the NFC Memory Tag waitlist and your contact details deleted.", preorder: false },
  partner_insights: { cta: "Join the waitlist", joined: "You're on the waitlist", submit: "Join the waitlist", done: "You're on the waitlist", cancel: "Leave waitlist", cancelBody: "We'll remove your Place Insights request and contact details.", preorder: false },
  partner_featured: { cta: "Join the waitlist", joined: "You're on the waitlist", submit: "Join the waitlist", done: "You're on the waitlist", cancel: "Leave waitlist", cancelBody: "We'll remove your Featured Pick request and contact details.", preorder: false },
  campus_event: { cta: "Talk to us", joined: "Request sent", submit: "Send request", done: "Request sent", cancel: "Withdraw request", cancelBody: "We'll remove your event request and contact details.", preorder: false },
};

export function OfferCard({ offer, state, onState, spec, album, tone = "calm", highlight }: {
  offer: Offer;
  state: WaitlistState | null;
  onState: (s: WaitlistState) => void;
  /** what the person would order (e.g. the album they just made) — stored with the entry */
  spec?: Record<string, string | number | boolean>;
  album?: AlbumPreviewData | null;
  tone?: MoodKey;
  highlight?: boolean;
}) {
  const { repo, toast, log } = useApp();
  const copy = COPY[offer.id];
  const partner = offer.audience === "partner";
  const joined = !!state?.mine[offer.id];
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [c, setC] = useState<Contact>({ name: "", contact: "", note: "" });
  const [form, setForm] = useState<NfcForm>("keyring");
  const [qty, setQty] = useState(1);
  const [sponsor, setSponsor] = useState(false);
  const [nfcTone, setNfcTone] = useState<MoodKey>(tone);
  const [engrave, setEngrave] = useState("");

  const submit = useCallback(async () => {
    if (!repo) return;
    const err = validateContact(c);
    if (err) return setError(err);
    setError(null);
    setBusy(true);
    try {
      const extra: Record<string, string | number | boolean> =
        offer.id === "nfc_tag" ? { form, quantity: qty, color: nfcTone, engraving: engrave.trim().slice(0, 14) } : offer.id === "partner_featured" ? { sponsorRewards: sponsor } : {};
      const s = await repo.joinWaitlist(offer.id, c.note.trim() || null, { ...(spec ?? {}), ...extra, name: c.name.trim(), contact: c.contact.trim() });
      onState(s);
      setDone(true);
      log("premium_interest", { product: offer.id, waitlist: true, preorder: copy.preorder });
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "Couldn't send this. Try again.");
    } finally {
      setBusy(false);
    }
  }, [repo, c, offer.id, form, qty, sponsor, nfcTone, engrave, spec, onState, log, copy.preorder]);

  const cancel = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      onState(await repo.leaveWaitlist(offer.id));
      setConfirm(false);
      toast(copy.preorder ? "Pre-order cancelled." : "Removed from the waitlist.");
    } finally {
      setBusy(false);
    }
  };

  const openSheet = () => {
    if (joined) return setConfirm(true);
    setDone(false);
    setError(null);
    setOpen(true);
  };

  return (
    <article className={cx("offer", partner && "is-partner", joined && "is-joined", highlight && "is-highlight")} aria-labelledby={`offer-${offer.id}`}>
      <h3 id={`offer-${offer.id}`} className="text-[16px] font-semibold tracking-[-0.01em]">{offer.name}</h3>
      <p className="offer-price">{offer.price} <span>{offer.unit}</span></p>
      <p className="text-[13.5px]">{offer.pitch}</p>
      <ul className="offer-list">
        {offer.includes.map((x) => <li key={x}><Icon name="check" className="h-4 w-4 shrink-0" />{x}</li>)}
      </ul>
      <div className="mt-auto grid gap-1.5">
        {joined ? (
          <>
            <p className="offer-joined" role="status"><Icon name="check" className="h-4 w-4" /> {copy.joined}</p>
            <button type="button" className="offer-cancel" onClick={() => setConfirm(true)}>{copy.cancel}</button>
          </>
        ) : (
          <Button small onClick={openSheet}>{copy.cta}</Button>
        )}
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} label={`${offer.name} — ${copy.cta}`} wide>
        {done ? (
          <div className="grid gap-4" role="status">
            <span className="offer-done-icon" aria-hidden><Icon name="check" className="h-7 w-7" /></span>
            <h2 className="text-[24px]">{copy.done}</h2>
            <p className="text-[14px] text-muted">
              {copy.preorder ? "You're on the waitlist. " : ""}We&apos;ll contact you at <b className="text-ink">{c.contact.trim()}</b>
              {partner ? " to set things up for " : " "}{partner ? <b className="text-ink">{c.name.trim()}</b> : "before anything is charged"}.
            </p>
            <Button onClick={() => setOpen(false)}>Done</Button>
          </div>
        ) : (
          <div className="order">
            <div className="order-preview">
              {offer.id === "printed_album" && <AlbumBookPreview album={album ?? null} />}
              {offer.id === "nfc_tag" && (
                <div className="grid gap-3">
                  <NfcTagStudio form={form} tone={nfcTone} onTone={setNfcTone} label={engrave} onLabel={setEngrave} album={album} />
                  <div className="nfc-forms" role="radiogroup" aria-label="Tag style">
                    {NFC_FORMS.map((f) => (
                      <button key={f.id} type="button" role="radio" aria-checked={form === f.id} className={cx("nfc-form", form === f.id && "is-on")} onClick={() => setForm(f.id)}>
                        <NfcFormArt form={f.id} tone={nfcTone} label={engrave} />
                        <b>{f.label}</b>
                        <span>{f.blurb}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {offer.id === "partner_insights" && <InsightsReport compact placeName={c.name.trim() || "Your café"} />}
              {offer.id === "partner_featured" && <FeaturedPickPreview compact brand={c.name} />}
              {offer.id === "campus_event" && (
                <div className="order-event">
                  <Icon name="map" className="h-8 w-8" />
                  <b>Your event, its own music field</b>
                  <p>Attendees drop and pick up songs across your venue; afterwards everyone gets a shared recap, and you get an aggregate report.</p>
                </div>
              )}
            </div>
            <div className="order-form">
              <div>
                <p className="mono text-[11px] uppercase tracking-[0.1em] text-muted">{offer.price} · {offer.unit}</p>
                <h2 className="text-[22px] tracking-[-0.02em]">{copy.preorder ? "Pre-order your printed album" : offer.name}</h2>
              </div>
              <ContactFields value={c} onChange={setC} partner={partner}
                noteLabel={offer.id === "campus_event" ? "Event name and date" : partner ? "Address or area" : undefined} />
              {offer.id === "nfc_tag" && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">Quantity</span>
                  <div className="qty" role="group" aria-label="Quantity">
                    <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Fewer">−</button>
                    <b className="mono" aria-live="polite">{qty}</b>
                    <button type="button" onClick={() => setQty((q) => Math.min(5, q + 1))} aria-label="More">+</button>
                  </div>
                </div>
              )}
              {offer.id === "partner_featured" && (
                <label className="flex items-start gap-2 text-[13px]">
                  <input type="checkbox" checked={sponsor} onChange={(e) => setSponsor(e.target.checked)} className="mt-0.5" />
                  <span>Also sponsor the weekly top-three rewards near my place</span>
                </label>
              )}
              {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}
              <Button onClick={() => void submit()} disabled={busy}>{busy ? "Sending…" : copy.submit}</Button>
              <p className="meta">No payment now. We use these details only to contact you about {offer.name}; cancel any time and they&apos;re deleted.</p>
            </div>
          </div>
        )}
      </Sheet>

      <ConfirmSheet open={confirm} title={copy.preorder ? "Cancel your pre-order?" : `${copy.cancel}?`} body={copy.cancelBody}
        yes={copy.cancel} onYes={() => void cancel()} onNo={() => setConfirm(false)} busy={busy} />
    </article>
  );
}

/** "Keep it as something more": pre-order the printed album, join the NFC tag waitlist. */
export function KeepsakeOffers({ spec, album, tone, title = "Keep it as something more" }: {
  spec?: Record<string, string | number | boolean>;
  album?: AlbumPreviewData | null;
  tone?: MoodKey;
  title?: string;
}) {
  const { state, setState } = useWaitlist();
  return (
    <section className="mt-10 grid gap-3" aria-labelledby="keepsakes-h">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="keepsakes-h" className="text-[24px]">{title}</h2>
        <span className="meta">Pay nothing now — we confirm before anything is charged</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {KEEPSAKES.map((o) => <OfferCard key={o.id} offer={o} state={state} onState={setState} spec={o.id === "printed_album" ? spec : undefined} album={album} tone={tone} />)}
      </div>
      <p className="meta">Run a café, venue or campus event? <Link href="/partners" className="underline">Soundscape for places</Link></p>
    </section>
  );
}

/** Partner offers in the order the page presents them: Place Insights · Featured Pick · Campus & Event. */
export function PartnerOffers({ children }: { children?: ReactNode }) {
  const { state, setState } = useWaitlist();
  const order: WaitlistProduct[] = ["partner_insights", "partner_featured", "campus_event"];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {order.map((id) => {
        const o = PARTNER_OFFERS.find((p) => p.id === id)!;
        return <OfferCard key={o.id} offer={o} state={state} onState={setState} highlight={id === "partner_featured"} />;
      })}
      {children}
    </div>
  );
}

export const waitlistTotal = (s: WaitlistState | null, ids: WaitlistProduct[]) => ids.reduce((n, id) => n + (s?.counts[id] ?? 0), 0);
