/**
 * The photos the staff upload for a flavor in /admin/menu, kept in Vercel
 * Blob, which serves them to /menu from its CDN. The browser shrinks a photo
 * and uploads it straight to Blob with a token from `menuPhotoUploadToken`
 * (./functions.ts); the photo's URL then goes into the menu like any other
 * change, and is on /menu once the menu is saved (`menu.save` only takes
 * URLs of this Blob prefix, `isUploadedPhoto`). After a save or a discard,
 * the browser has `deleteUnusedMenuPhotos` delete the photos left out of the
 * saved menu.
 *
 * Needs `BLOB_READ_WRITE_TOKEN`, which Vercel sets when a Blob store is
 * connected to the project (README, "The menu"). Every deployment with it
 * uses the same store, each in a folder of its own (`photoFolder`).
 *
 * The server functions in ./functions.ts check who is calling and talk to
 * Blob; this file decides names and what may be deleted, kept apart so it
 * can be tested without them.
 */
import {
  MENU_PHOTO_PREFIX,
  ownsMenuPhoto,
  uploadedPhotos,
  type MenuContent,
} from "../../convex/lib/menu";

/** Largest file accepted; the browser shrinks photos well below it first. */
export const MAX_PHOTO_BYTES = 1024 * 1024;

/** How long the browser has to start the upload with its token. */
export const UPLOAD_TOKEN_TTL_MS = 5 * 60 * 1000;

/**
 * How long browsers and Blob's CDN keep a photo, in seconds. A photo never
 * changes: another one gets another name.
 */
export const PHOTO_CACHE_SECONDS = 365 * 24 * 60 * 60;

/** The kinds the browser encodes photos as (`src/lib/image.ts`), and their extensions. */
const PHOTO_TYPES = { "image/webp": "webp", "image/jpeg": "jpg" } as const;
export type PhotoType = keyof typeof PHOTO_TYPES;

/** Most photos one call deletes: more than the menu can hold. */
const MAX_DELETE = 500;

export function isPhotoType(contentType: unknown): contentType is PhotoType {
  return typeof contentType === "string" && Object.hasOwn(PHOTO_TYPES, contentType);
}

/**
 * Where a deployment uploads, and the only place it deletes from:
 * `menu/production/`, `menu/preview/`, or `menu/dev/` for a dev server
 * (`vercelEnv` is Vercel's `VERCEL_ENV`). A dev server whose menu came from
 * production's data never deletes a photo production shows.
 */
export function photoFolder(vercelEnv: string | undefined): string {
  const folder = vercelEnv === "production" || vercelEnv === "preview" ? vercelEnv : "dev";
  return `${MENU_PHOTO_PREFIX}${folder}/`;
}

/** A new photo's name in the store: random, so no upload replaces another. */
export function newPhotoPathname(
  vercelEnv: string | undefined,
  contentType: PhotoType,
  orgId: string,
  id: string = crypto.randomUUID(),
): string {
  return `${photoFolder(vercelEnv)}${orgId}/${id}.${PHOTO_TYPES[contentType]}`;
}

/**
 * The photos of `urls` (as the browser sent them) this deployment may
 * delete: uploaded photos of its own folder, each once.
 */
export function deletablePhotos(
  urls: unknown,
  vercelEnv: string | undefined,
  restaurant: { orgId: string; isPrimary: boolean },
): string[] {
  if (!Array.isArray(urls)) return [];
  const folder = `/${photoFolder(vercelEnv)}`;
  const deletable = urls.filter(
    (url): url is string =>
      typeof url === "string" &&
      ownsMenuPhoto(url, restaurant) &&
      new URL(url).pathname.startsWith(folder),
  );
  return [...new Set(deletable)].slice(0, MAX_DELETE);
}

/**
 * Those of `urls` the saved menu doesn't show. Read from the saved menu
 * itself, so a photo it shows is never deleted, whatever the browser sent.
 * Photos other staff uploaded for changes they haven't saved yet are never
 * in `urls`: each browser only sends its own.
 */
export function unusedPhotos(urls: readonly string[], saved: MenuContent): string[] {
  const shown = new Set(uploadedPhotos(saved));
  return urls.filter((url) => !shown.has(url));
}
