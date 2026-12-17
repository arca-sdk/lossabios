import * as Effect from "effect/Effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { menuPhotoUploadToken } from "#/server/functions";
import { put } from "@vercel/blob/client";
import { photoUploadMessage, uploadMenuPhoto } from "./menu-photo-upload";

vi.mock("#/server/functions", () => ({ menuPhotoUploadToken: vi.fn() }));
vi.mock("@vercel/blob/client", () => ({ put: vi.fn() }));
vi.mock("./image", () => ({
  ImageError: class extends Error {},
  shrinkImage: () => Effect.succeed({ blob: new Blob(), contentType: "image/webp" }),
}));

const file = new File(["photo"], "photo.jpg", { type: "image/jpeg" });
const upload = { ok: true as const, pathname: "menu/dev/photo.webp", token: "token" };

afterEach(() => vi.resetAllMocks());

describe("uploadMenuPhoto", () => {
  it("does not start a discarded upload after the token arrives", async () => {
    const controller = new AbortController();
    const reason = new Error("discarded");
    vi.mocked(menuPhotoUploadToken).mockImplementationOnce(async () => {
      controller.abort(reason);
      return upload;
    });
    await expect(uploadMenuPhoto(file, controller.signal)).rejects.toBe(reason);
    expect(put).not.toHaveBeenCalled();
  });

  it("returns a completed upload's URL for cleanup even if discard raced it", async () => {
    const controller = new AbortController();
    const url = "https://example.test/photo.webp";
    vi.mocked(menuPhotoUploadToken).mockResolvedValueOnce(upload);
    vi.mocked(put).mockImplementationOnce(async () => {
      controller.abort();
      return {
        url,
        downloadUrl: url,
        pathname: upload.pathname,
        contentType: "image/webp",
        contentDisposition: "inline",
        etag: "etag",
      };
    });
    await expect(uploadMenuPhoto(file, controller.signal)).resolves.toBe(url);
    expect(put).toHaveBeenCalledWith(
      upload.pathname,
      expect.any(Blob),
      expect.objectContaining({
        abortSignal: controller.signal,
      }),
    );
  });

  it("keeps a refusal's message and passes unexpected errors through unchanged", async () => {
    const { signal } = new AbortController();
    const message = "Tu sesión no puede cambiar el menú.";
    vi.mocked(menuPhotoUploadToken).mockResolvedValueOnce({ ok: false, message });
    await expect(uploadMenuPhoto(file, signal).catch(photoUploadMessage)).resolves.toBe(message);
    const error = new TypeError("offline");
    vi.mocked(menuPhotoUploadToken).mockRejectedValueOnce(error);
    await expect(uploadMenuPhoto(file, signal)).rejects.toBe(error);
    expect(put).not.toHaveBeenCalled();
  });
});
