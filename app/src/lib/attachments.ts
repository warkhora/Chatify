import { getDownloadURL, ref, uploadBytesResumable } from "firebase/storage";
import { storage } from "./firebase";
import { CHAT_IMAGE, compressImage } from "./images";
import type { Attachment, ConvRef } from "./types";
import { convKey } from "./types";

/** Firestore documents max out at 1 MiB; base64 adds ~33%, so keep raw files under ~700 KB. */
export const INLINE_MAX_BYTES = 700 * 1024;
export const STORAGE_MAX_BYTES = 25 * 1024 * 1024;

let storageAvailable: boolean | null = null;

export interface PreparedUpload {
  attachment: Attachment;
  /** base64 data URL when the file has to be stored inline in Firestore */
  inlineData?: string;
}

function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Uploads to Firebase Storage when it's enabled. If Storage isn't set up for
 * the project yet, small files fall back to being stored inline in Firestore.
 */
export async function prepareUpload(c: ConvRef, uid: string, file: File): Promise<PreparedUpload> {
  const base: Attachment = {
    id: randomId(),
    name: file.name.slice(0, 120) || "file",
    type: (file.type || "application/octet-stream").slice(0, 100),
    size: file.size,
  };

  if (storageAvailable !== false && file.size <= STORAGE_MAX_BYTES) {
    try {
      const r = ref(storage, `attachments/${convKey(c)}/${uid}/${base.id}-${base.name.replace(/[^\w.\-]+/g, "_")}`);
      const task = uploadBytesResumable(r, file, { contentType: base.type });
      // The first upload doubles as a probe: if Storage isn't set up, the SDK keeps
      // retrying, so give up quickly and fall back to inline storage.
      const probe = storageAvailable === null ? setTimeout(() => task.cancel(), 6000) : undefined;
      task.on("state_changed", (s) => {
        if (s.bytesTransferred > 0) clearTimeout(probe);
      }, () => {});
      try {
        await task;
      } finally {
        clearTimeout(probe);
      }
      const url = await getDownloadURL(r);
      storageAvailable = true;
      return { attachment: { ...base, url } };
    } catch (err) {
      if (storageAvailable === true) throw new Error("Upload failed. Check your connection and try again.");
      storageAvailable = false;
      console.info("Firebase Storage unavailable, using inline attachments.", err);
    }
  }

  // Large photos are re-encoded so they fit inside a Firestore document.
  if (file.type.startsWith("image/") && file.type !== "image/svg+xml" && (file.size > INLINE_MAX_BYTES || /^image\/(jpeg|png|webp|heic|heif|bmp)$/.test(file.type) && file.size > 300 * 1024)) {
    const img = await compressImage(file, CHAT_IMAGE);
    const name = base.name.replace(/\.[a-z0-9]+$/i, "") + (img.type === "image/webp" ? ".webp" : ".jpg");
    return { attachment: { ...base, name, type: img.type, size: img.bytes, inline: true, width: img.width, height: img.height }, inlineData: img.dataUrl };
  }
  if (file.size > INLINE_MAX_BYTES) {
    throw new Error(`"${base.name}" is ${formatBytes(file.size)}. Until file storage is enabled, files other than images are limited to ${formatBytes(INLINE_MAX_BYTES)}.`);
  }
  const data = await readAsDataUrl(file);
  return { attachment: { ...base, inline: true }, inlineData: data };
}
