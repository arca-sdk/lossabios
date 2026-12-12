import { put } from "@vercel/blob/client";

import { deleteUnusedMenuPhotos, menuPhotoUploadToken } from "#/server/functions";
import { ImageError, shrinkImage } from "./image";
import { captureError } from "./monitoring";

/**
 * Uploading a flavor's photo from /admin/menu (see src/server/menu-photos.ts
 * for where it goes and why).
 */

/** Why the server refused an upload, in its words. */
class RefusedError extends Error {}

/**
 * Shrinks `file` and uploads it straight to Vercel Blob. Returns the photo's
 * URL, for the flavor: it is on /menu once the menu is saved.
 */
export async function uploadMenuPhoto(file: File, signal: AbortSignal): Promise<string> {
  const image = await shrinkImage(file);
  signal.throwIfAborted();
  const upload = await menuPhotoUploadToken({ data: { contentType: image.contentType } });
  if (!upload.ok) throw new RefusedError(upload.message);
  const blob = await put(upload.pathname, image.blob, {
    access: "public",
    token: upload.token,
    contentType: image.contentType,
    abortSignal: signal,
  });
  return blob.url;
}

/** What to tell the staff when `uploadMenuPhoto` fails. */
export function photoUploadMessage(error: unknown): string {
  if (error instanceof ImageError || error instanceof RefusedError) return error.message;
  captureError(error, { contexts: { upload: { what: "menu photo" } } });
  return "No se pudo subir la foto. Revisá la conexión y probá de nuevo.";
}

/**
 * Has the server delete those of `urls` the saved menu doesn't show. Nothing
 * waits for it: a photo left behind only takes room in the store.
 */
export function deleteUnusedPhotos(urls: readonly string[]): void {
  if (urls.length === 0) return;
  deleteUnusedMenuPhotos({ data: { urls: [...urls] } }).catch((error: unknown) => {
    console.error("Could not delete the menu's unused photos:", error);
  });
}
