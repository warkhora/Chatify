/**
 * Client-side image compression so large photos (2–15 MB) fit comfortably
 * inside Firestore documents. Everything is re-encoded on a canvas, which
 * also strips EXIF metadata (location etc.) from photos.
 */

export interface CompressOptions {
  /** Longest edge in pixels. */
  maxSize: number;
  /** Maximum encoded size in bytes. */
  maxBytes: number;
  /** Crop to a centered square first (avatars, emoji, icons). */
  square?: boolean;
  /** Crop to a width/height aspect ratio (banners). */
  aspect?: number;
  /** Preferred output type. */
  type?: "image/webp" | "image/png" | "image/jpeg";
}

export interface CompressedImage {
  dataUrl: string;
  bytes: number;
  width: number;
  height: number;
  type: string;
}

export const dataUrlBytes = (url: string) => Math.floor(((url.length - url.indexOf(",") - 1) * 3) / 4);

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
}

export async function compressImage(file: Blob, opts: CompressOptions): Promise<CompressedImage> {
  if (!file.type.startsWith("image/")) throw new Error("That file isn't an image.");
  const src = await decode(file);
  const sw = "naturalWidth" in src ? src.naturalWidth : src.width;
  const sh = "naturalHeight" in src ? src.naturalHeight : src.height;
  if (!sw || !sh) throw new Error("That image couldn't be read.");

  // Source crop rectangle.
  let cx = 0, cy = 0, cw = sw, ch = sh;
  const aspect = opts.square ? 1 : opts.aspect;
  if (aspect) {
    if (sw / sh > aspect) {
      cw = Math.round(sh * aspect);
      cx = Math.round((sw - cw) / 2);
    } else {
      ch = Math.round(sw / aspect);
      cy = Math.round((sh - ch) / 2);
    }
  }

  const type = opts.type ?? "image/webp";
  let scale = Math.min(1, opts.maxSize / Math.max(cw, ch));
  let quality = 0.86;

  for (let attempt = 0; attempt < 12; attempt++) {
    const w = Math.max(1, Math.round(cw * scale));
    const h = Math.max(1, Math.round(ch * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    if (type === "image/jpeg") {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(src as CanvasImageSource, cx, cy, cw, ch, 0, 0, w, h);
    const dataUrl = canvas.toDataURL(type, quality);
    const bytes = dataUrlBytes(dataUrl);
    if (bytes <= opts.maxBytes) {
      if ("close" in src) src.close();
      return { dataUrl, bytes, width: w, height: h, type: dataUrl.slice(5, dataUrl.indexOf(";")) };
    }
    // Lower quality first, then shrink dimensions.
    if (quality > 0.55 && type !== "image/png") quality -= 0.12;
    else scale *= 0.8;
  }
  if ("close" in src) src.close();
  throw new Error("That image couldn't be compressed enough. Try a smaller one.");
}

export function readFileAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

/* Presets used across the app. */
export const AVATAR_FULL = { maxSize: 512, maxBytes: 650 * 1024, square: true } satisfies CompressOptions;
export const AVATAR_THUMB = { maxSize: 96, maxBytes: 24 * 1024, square: true } satisfies CompressOptions;
export const BANNER_IMAGE = { maxSize: 1500, maxBytes: 600 * 1024, aspect: 3 } satisfies CompressOptions;
export const SERVER_ICON = { maxSize: 192, maxBytes: 90 * 1024, square: true } satisfies CompressOptions;
export const GROUP_ICON = SERVER_ICON;
export const EMOJI_IMAGE = { maxSize: 128, maxBytes: 60 * 1024, square: false } satisfies CompressOptions;
export const CHAT_IMAGE = { maxSize: 2048, maxBytes: 690 * 1024 } satisfies CompressOptions;

/** Pick an image file with the system file dialog. */
export function pickImageFile(accept = "image/png,image/jpeg,image/webp,image/gif"): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}
