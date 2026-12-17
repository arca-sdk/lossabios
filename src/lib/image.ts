import * as Effect from "effect/Effect";

/**
 * Longest side, in pixels, an uploaded menu photo is stored at. /menu shows
 * a flavor's photo at most 160 pixels wide, so this stays sharp on a phone's
 * screen (three or four device pixels to one) while the file stays small.
 */
export const MENU_PHOTO_MAX_SIDE = 640;

/** Why a photo can't be used, in words the staff can act on. */
export class ImageError extends Error {}

export interface ShrunkImage {
  blob: Blob;
  contentType: "image/webp" | "image/jpeg";
}

function encode(canvas: HTMLCanvasElement, type: string) {
  return Effect.callback<Blob | null>((resume) => {
    canvas.toBlob((blob) => resume(Effect.succeed(blob)), type, 0.85);
  });
}

const draw = Effect.fn("MenuPhotos.draw")(function* (bitmap: ImageBitmap) {
  const scale = Math.min(1, MENU_PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context)
    return yield* Effect.fail(new ImageError("El navegador no pudo procesar la imagen."));
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
});

/**
 * Scales a photo down to at most `MENU_PHOTO_MAX_SIDE` on its longest side,
 * on a white background (the tiles on /menu are white), and encodes it as
 * WebP, or JPEG where the browser can't encode WebP: a 10 MB phone photo
 * uploads as a file of some 50 KB, which /menu serves as it is. Runs in the
 * browser before the upload.
 */
export const shrinkImage = Effect.fn("MenuPhotos.shrinkImage")(function* (
  file: File,
): Effect.fn.Return<ShrunkImage, ImageError> {
  if (!file.type.startsWith("image/")) {
    return yield* Effect.fail(new ImageError("Elegí un archivo de imagen (JPG, PNG o WebP)."));
  }
  // Release the full-size photo before encoding, even when drawing fails.
  const canvas = yield* Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => createImageBitmap(file, { imageOrientation: "from-image" }),
      catch: (cause) =>
        new ImageError("No se pudo leer la imagen. Probá con un JPG o un PNG.", { cause }),
    }),
    draw,
    (bitmap) => Effect.sync(() => bitmap.close()),
  );

  const webp = yield* encode(canvas, "image/webp");
  // A browser that can't encode WebP hands back a PNG instead.
  if (webp?.type === "image/webp") return { blob: webp, contentType: "image/webp" };
  const jpeg = yield* encode(canvas, "image/jpeg");
  if (!jpeg) return yield* Effect.fail(new ImageError("El navegador no pudo procesar la imagen."));
  return { blob: jpeg, contentType: "image/jpeg" };
});
