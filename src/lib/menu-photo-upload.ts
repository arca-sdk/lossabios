import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";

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
const upload = Effect.fn("MenuPhotos.upload")(function* (file: File, signal: AbortSignal) {
  const image = yield* shrinkImage(file);
  signal.throwIfAborted();
  const token = yield* Effect.tryPromise(() =>
    menuPhotoUploadToken({ data: { contentType: image.contentType } }),
  );
  if (!token.ok) return yield* Effect.fail(new RefusedError(token.message));
  signal.throwIfAborted();
  const blob = yield* Effect.tryPromise(async () => {
    const { put } = await import("@vercel/blob/client");
    signal.throwIfAborted();
    return put(token.pathname, image.blob, {
      access: "public",
      token: token.token,
      contentType: image.contentType,
      abortSignal: signal,
    });
  });
  return blob.url;
});

export function uploadMenuPhoto(file: File, signal: AbortSignal): Promise<string> {
  // A completed upload must still return its URL for cleanup if discard raced it.
  return upload(file, signal).pipe(
    Effect.mapError((error) => (Cause.isUnknownError(error) ? error.cause : error)),
    Effect.runPromise,
  );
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
  Effect.runFork(
    Effect.tryPromise(() => deleteUnusedMenuPhotos({ data: { urls: [...urls] } })).pipe(
      Effect.catch((error) =>
        Effect.sync(() => console.error("Could not delete the menu's unused photos:", error.cause)),
      ),
    ),
  );
}
