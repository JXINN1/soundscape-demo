"use client";

/**
 * Client-side photo preparation. Re-encoding through a canvas produces a new JPEG without the original
 * EXIF block, so embedded metadata (including GPS position) is not uploaded or shared.
 */
export const PHOTO_INPUT_MAX_BYTES = 15 * 1024 * 1024;
export const PHOTO_OUTPUT_MAX_BYTES = 1.8 * 1024 * 1024;
const MAX_EDGE = 1600;
const ACCEPTED = /^image\/(jpeg|png|webp|heic|heif|gif)$/i;

export class PhotoError extends Error {}

export interface PreparedPhoto {
  blob: Blob;
  width: number;
  height: number;
  previewUrl: string;
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (!ACCEPTED.test(file.type) && !/\.(jpe?g|png|webp|heic|heif|gif)$/i.test(file.name)) {
    throw new PhotoError("Choose a JPEG, PNG, WebP or HEIC photo.");
  }
  if (file.size > PHOTO_INPUT_MAX_BYTES) throw new PhotoError("This photo is larger than 15 MB. Choose a smaller one.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    throw new PhotoError("This photo couldn't be read in this browser. Try a JPEG or PNG.");
  }
  try {
    let quality = 0.82;
    let edge = MAX_EDGE;
    for (let attempt = 0; attempt < 4; attempt++) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new PhotoError("This browser can't process photos.");
      ctx.drawImage(bitmap, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
      if (!blob) throw new PhotoError("The photo couldn't be compressed.");
      if (blob.size <= PHOTO_OUTPUT_MAX_BYTES) return { blob, width: w, height: h, previewUrl: URL.createObjectURL(blob) };
      quality -= 0.12;
      edge = Math.round(edge * 0.8);
    }
    throw new PhotoError("The photo is still too large after compression.");
  } finally {
    bitmap.close();
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
