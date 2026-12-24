/**
 * Native sharing: the phone's share sheet (Instagram Stories, KakaoTalk, Messages…) when the browser can share files,
 * otherwise a download (images) or the clipboard (links). Never uploads anything itself.
 */
export type ShareOutcome = "shared" | "downloaded" | "copied" | "cancelled" | "failed";

export function canShareFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function" || typeof File === "undefined") return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array([137, 80, 78, 71])], "probe.png", { type: "image/png" })] });
  } catch {
    return false;
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob();
}

/** Share an image through the share sheet; falls back to downloading it. */
export async function shareImage(blob: Blob, filename: string, meta: { title: string; text?: string }): Promise<ShareOutcome> {
  const file = new File([blob], filename, { type: blob.type || "image/png" });
  if (canShareFiles() && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: meta.title, text: meta.text });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
      // fall through to a download
    }
  }
  try {
    downloadBlob(blob, filename);
    return "downloaded";
  } catch {
    return "failed";
  }
}

/** Share a link through the share sheet; falls back to copying it. */
export async function shareLink(meta: { title: string; text?: string; url: string }): Promise<ShareOutcome> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(meta);
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(meta.url);
    return "copied";
  } catch {
    return "failed";
  }
}
