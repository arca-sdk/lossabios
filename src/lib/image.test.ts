import * as Effect from "effect/Effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImageError, shrinkImage } from "./image";

const photo = new File(["photo"], "photo.jpg", { type: "image/jpeg" });

function browser(drawImage = vi.fn()) {
  const bitmap = { width: 2000, height: 1000, close: vi.fn() };
  const toBlob = vi.fn((send: BlobCallback, type: string) => send(new Blob([], { type })));
  const canvas = { getContext: () => ({ fillRect: vi.fn(), drawImage }), toBlob };
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
  vi.stubGlobal("document", { createElement: () => canvas });
  return { bitmap, drawImage, toBlob };
}

afterEach(() => vi.unstubAllGlobals());

describe("shrinkImage", () => {
  it("releases the original before encoding, including when WebP needs a JPEG fallback", async () => {
    const { bitmap, drawImage, toBlob } = browser();
    toBlob.mockImplementationOnce((send) => send(new Blob([], { type: "image/png" })));
    const result = await Effect.runPromise(shrinkImage(photo));
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 640, 320);
    expect(bitmap.close).toHaveBeenCalledExactlyOnceWith();
    expect(bitmap.close).toHaveBeenCalledBefore(toBlob);
    expect(result.contentType).toBe("image/jpeg");
    expect(result.blob.type).toBe("image/jpeg");
  });

  it("closes the bitmap if drawing fails", async () => {
    const error = new Error("draw failed");
    const { bitmap, toBlob } = browser(
      vi.fn(() => {
        throw error;
      }),
    );
    await expect(Effect.runPromise(shrinkImage(photo))).rejects.toBe(error);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it("reports unreadable files to the staff", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("bad image")));
    await expect(Effect.runPromise(shrinkImage(photo))).rejects.toBeInstanceOf(ImageError);
  });
});
