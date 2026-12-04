"use client";

import { useEffect, useState } from "react";
import { NOTE_MAX, type Emotion, type PublicDrop } from "@/lib/domain/types";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { Sheet } from "../Sheet";
import { Button, EmotionPicker, Icon, Notice } from "../ui";

/** Optional, after-the-fact private feeling + note for a picked-up song (never shared with the source). */
export function ReflectionSheet({ target, onClose }: { target: { drop: PublicDrop; position: number; soundmarkId: string } | null; onClose: () => void }) {
  const { repo, data, refresh, toast } = useApp();
  const [emotion, setEmotion] = useState<Emotion | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const m = data?.soundmarks.find((x) => x.id === target.soundmarkId);
    setEmotion(m?.emotion ?? null);
    setNote(m?.note ?? "");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.soundmarkId]);

  if (!target) return null;
  const item = target.drop.items.find((i) => i.position === target.position);
  const save = async () => {
    if (!repo) return;
    setBusy(true);
    setError(null);
    try {
      await repo.updateSoundmark(target.soundmarkId, { emotion, note: note.trim() || null });
      await refresh();
      toast("Saved privately");
      onClose();
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "Not saved — try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={!!target} onClose={onClose} label="Make it yours">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[22px]">{item ? item.title : target.drop.title}</h2>
        <span className="tag tag-private"><Icon name="lock" className="h-3 w-3" /> Only you</span>
      </div>
      <p className="meta">In your Archive. Add how it feels to you — the source never sees this.</p>
      <EmotionPicker value={emotion} onChange={setEmotion} label="Your feeling (optional)" />
      <label className="grid gap-1.5 text-[13px] font-semibold">
        Your note (optional)
        <textarea className="input font-normal" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why does this stay with you?" />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <Button block onClick={save} disabled={busy}>{busy ? "Saving…" : "Save privately"}</Button>
    </Sheet>
  );
}
