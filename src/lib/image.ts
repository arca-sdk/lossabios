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

function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));
}

/**
 * Scales a photo down to at most `MENU_PHOTO_MAX_SIDE` on its longest side,
 * on a white background (the tiles on /menu are white), and encodes it as
 * WebP, or JPEG where the browser can't encode WebP: a 10 MB phone photo
 * uploads as a file of some 50 KB, which /menu serves as it is. Runs in the
 * browser before the upload.
 */
export async function shrinkImage(file: File): Promise<ShrunkImage> {
  if (!file.type.startsWith("image/")) {
    throw new ImageError("Elegí un archivo de imagen (JPG, PNG o WebP).");
  }
  let bitmap: ImageBitmap;
  try {
    // A phone's photo is stored sideways, with a note to turn it.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageError("No se pudo leer la imagen. Probá con un JPG o un PNG.");
  }
  const scale = Math.min(1, MENU_PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new ImageError("El navegador no pudo procesar la imagen.");
  }
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const webp = await encode(canvas, "image/webp");
  // A browser that can't encode WebP hands back a PNG instead.
  if (webp?.type === "image/webp") return { blob: webp, contentType: "image/webp" };
  const jpeg = await encode(canvas, "image/jpeg");
  if (!jpeg) throw new ImageError("El navegador no pudo procesar la imagen.");
  return { blob: jpeg, contentType: "image/jpeg" };
}
