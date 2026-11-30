"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TrackInfo } from "@/lib/domain/types";
import { ERROR_MESSAGES, MAX_CLIP_BYTES, type RecognizeResponse } from "@/lib/recognition/normalize";
import { extensionFor, pickMimeType } from "./recorderSupport";

export const RECORD_MS = 10_000;
const UPLOAD_TIMEOUT_MS = 30_000;

export type RecognizerState =
  | { phase: "idle" }
  | { phase: "permission" }
  | { phase: "recording"; startedAt: number }
  | { phase: "identifying" }
  | { phase: "matched"; track: TrackInfo }
  | { phase: "no_match" }
  | { phase: "cancelled" }
  | { phase: "error"; code: string; message: string };

interface Options {
  getAccessToken: () => Promise<string | null>;
}

/**
 * Microphone → ~10 s clip → POST /api/recognize.
 * - One attempt at a time; an attempt token guards every async continuation so a late permission
 *   grant or late response after Cancel never resurrects the flow.
 * - All microphone tracks are stopped on completion, error, cancellation and unmount.
 */
export function useRecognizer({ getAccessToken }: Options) {
  const [state, setState] = useState<RecognizerState>({ phase: "idle" });
  const attempt = useRef(0);
  const busy = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const upload = useRef<AbortController | null>(null);

  const releaseMic = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const r = recorder.current;
    recorder.current = null;
    if (r && r.state !== "inactive") {
      try {
        r.stop();
      } catch {
        /* already stopped */
      }
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const fail = useCallback(
    (id: number, code: string, message: string) => {
      if (id !== attempt.current) return;
      releaseMic();
      busy.current = false;
      setState({ phase: "error", code, message });
    },
    [releaseMic],
  );

  const identify = useCallback(
    async (id: number, blob: Blob, mime: string) => {
      if (blob.size === 0) return fail(id, "empty_clip", ERROR_MESSAGES.empty_clip);
      if (blob.size > MAX_CLIP_BYTES) return fail(id, "too_large", ERROR_MESSAGES.too_large);
      setState({ phase: "identifying" });
      const ctrl = new AbortController();
      upload.current = ctrl;
      const to = setTimeout(() => ctrl.abort("timeout"), UPLOAD_TIMEOUT_MS);
      try {
        const fd = new FormData();
        fd.set("file", new File([blob], `clip.${extensionFor(mime)}`, { type: mime.split(";")[0] }));
        const token = await getAccessToken();
        const res = await fetch("/api/recognize", {
          method: "POST",
          body: fd,
          signal: ctrl.signal,
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          cache: "no-store",
        });
        let body: RecognizeResponse;
        try {
          body = (await res.json()) as RecognizeResponse;
        } catch {
          return fail(id, "provider_error", "The server returned an unexpected response. Try again.");
        }
        if (id !== attempt.current) return;
        busy.current = false;
        if (body.status === "matched") setState({ phase: "matched", track: body.track });
        else if (body.status === "no_match") setState({ phase: "no_match" });
        else setState({ phase: "error", code: body.code, message: body.message });
      } catch (e) {
        if (id !== attempt.current) return;
        const timedOut = ctrl.signal.aborted && ctrl.signal.reason === "timeout";
        fail(
          id,
          timedOut ? "timeout" : "network",
          timedOut ? ERROR_MESSAGES.timeout : "Couldn't reach the server. Check your connection and try again.",
        );
        void e;
      } finally {
        clearTimeout(to);
        if (upload.current === ctrl) upload.current = null;
      }
    },
    [fail, getAccessToken],
  );

  const start = useCallback(async () => {
    if (busy.current) return; // no overlapping recordings or duplicate uploads
    busy.current = true;
    const id = ++attempt.current;

    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return fail(id, "unsupported", "This browser can't record audio here. Use HTTPS in Safari or Chrome, or enter the song manually.");
    }
    if (typeof MediaRecorder === "undefined") {
      return fail(id, "unsupported", "This browser doesn't support audio recording. Enter the song manually instead.");
    }
    setState({ phase: "permission" });

    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) {
      if (id !== attempt.current) return;
      const name = (e as DOMException)?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        return fail(id, "permission_denied", "Microphone access was blocked. Allow it in your browser's site settings, or enter the song manually.");
      }
      if (name === "NotFoundError" || name === "OverconstrainedError") {
        return fail(id, "no_microphone", "No microphone was found on this device.");
      }
      return fail(id, "mic_error", "The microphone couldn't be started. Try again or enter the song manually.");
    }
    // Late permission resolution after Cancel/unmount: release immediately.
    if (id !== attempt.current) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.current = s;

    const chosen = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    let r: MediaRecorder;
    try {
      r = chosen ? new MediaRecorder(s, { mimeType: chosen }) : new MediaRecorder(s);
    } catch {
      return fail(id, "unsupported", "This browser can't record in a supported format. Enter the song manually instead.");
    }
    recorder.current = r;
    const chunks: Blob[] = [];
    r.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    r.onerror = () => fail(id, "recording_failed", "Recording stopped unexpectedly. Try again.");
    r.onstop = () => {
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      if (id !== attempt.current) return;
      const actualMime = r.mimeType || chosen || "audio/webm";
      const blob = new Blob(chunks, { type: actualMime.split(";")[0] });
      void identify(id, blob, actualMime);
    };
    try {
      r.start(1000);
    } catch {
      return fail(id, "recording_failed", "Recording couldn't start. Try again.");
    }
    setState({ phase: "recording", startedAt: Date.now() });
    timer.current = setTimeout(() => {
      if (id !== attempt.current) return;
      if (r.state !== "inactive") r.stop();
    }, RECORD_MS);
  }, [fail, identify]);

  const cancel = useCallback(() => {
    attempt.current += 1; // invalidates every pending continuation
    upload.current?.abort("cancelled");
    upload.current = null;
    releaseMic();
    busy.current = false;
    setState({ phase: "cancelled" });
  }, [releaseMic]);

  const reset = useCallback(() => {
    attempt.current += 1;
    upload.current?.abort("reset");
    releaseMic();
    busy.current = false;
    setState({ phase: "idle" });
  }, [releaseMic]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && recorder.current) cancel();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      attempt.current += 1;
      upload.current?.abort("unmount");
      releaseMic();
      busy.current = false;
    };
  }, [cancel, releaseMic]);

  return { state, start, cancel, reset };
}
