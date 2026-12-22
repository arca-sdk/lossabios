import { describe, expect, it } from "vitest";

import { DEFAULT_MENU, isUploadedPhoto, uploadedPhotos } from "../../convex/lib/menu";
import {
  deletablePhotos,
  isPhotoType,
  newPhotoPathname,
  photoFolder,
  unusedPhotos,
} from "./menu-photos";

const primary = { orgId: "org_1", isPrimary: true };
const second = { orgId: "org_2", isPrimary: false };
const STORE = "https://ab12cd34.public.blob.vercel-storage.com";
const photo = (folder: string, name: string) => `${STORE}/menu/${folder}/${name}.webp`;

describe("a new photo", () => {
  it("goes in its deployment's folder, with a random name", () => {
    expect(photoFolder("production")).toBe("menu/production/");
    expect(photoFolder("preview")).toBe("menu/preview/");
    // A dev server, or anything unexpected.
    expect(photoFolder(undefined)).toBe("menu/dev/");
    expect(photoFolder("development")).toBe("menu/dev/");

    expect(newPhotoPathname("production", "image/jpeg", primary.orgId, "abc")).toBe(
      "menu/production/org_1/abc.jpg",
    );
    const a = newPhotoPathname(undefined, "image/webp", primary.orgId);
    expect(a).toMatch(/^menu\/dev\/org_1\/[0-9a-f-]{36}\.webp$/);
    expect(newPhotoPathname(undefined, "image/webp", primary.orgId)).not.toBe(a);
  });

  it("is a URL the menu takes, once Blob stores it", () => {
    expect(
      isUploadedPhoto(`${STORE}/${newPhotoPathname("production", "image/webp", primary.orgId)}`),
    ).toBe(true);
  });

  it("is WebP or JPEG, what the browser encodes it as", () => {
    expect(isPhotoType("image/webp")).toBe(true);
    expect(isPhotoType("image/jpeg")).toBe(true);
    for (const type of ["image/png", "image/svg+xml", "text/html", "toString", undefined, 1]) {
      expect(isPhotoType(type), String(type)).toBe(false);
    }
  });
});

describe("deleting photos", () => {
  it("only takes this deployment's uploaded photos, each once", () => {
    const own = photo("production", "a");
    expect(
      deletablePhotos(
        [
          own,
          own,
          photo("dev", "b"),
          photo("preview", "c"),
          "/drinks/okf-uva.webp",
          `${STORE}/products/x.webp`,
          "https://example.com/menu/production/x.webp",
          42,
        ],
        "production",
        primary,
      ),
    ).toEqual([own]);
    expect(
      deletablePhotos([photo("production", "a"), photo("dev", "b")], undefined, primary),
    ).toEqual([photo("dev", "b")]);
  });

  it("only deletes its own photos, including legacy uploads for the public restaurant", () => {
    const legacy = photo("production", "old");
    const first = photo("production/org_1", "a");
    const other = photo("production/org_2", "b");
    const urls = [legacy, first, other, photo("production/org_2", "%2Fother")];
    expect(deletablePhotos(urls, "production", primary)).toEqual([legacy, first]);
    expect(deletablePhotos(urls, "production", second)).toEqual([other]);
  });

  it("takes nothing from what isn't a list", () => {
    expect(deletablePhotos(undefined, "production", primary)).toEqual([]);
    expect(deletablePhotos(photo("production", "a"), "production", primary)).toEqual([]);
  });

  it("never deletes a photo the saved menu shows", () => {
    const saved = structuredClone(DEFAULT_MENU);
    saved.beverages[0].flavors[1].image = photo("production", "kept");
    expect(
      unusedPhotos([photo("production", "kept"), photo("production", "replaced")], saved),
    ).toEqual([photo("production", "replaced")]);
  });

  it("deletes a photo once the saved menu has it removed, and leaves /public/drinks alone", () => {
    const removed = photo("production", "removed");
    const before = structuredClone(DEFAULT_MENU);
    before.beverages[0].flavors[1].image = removed;
    // What /admin/menu sends after a save: the photos the menu showed before it.
    const sent = [...uploadedPhotos(before), "/drinks/okf-uva.webp"];
    expect(sent).toEqual([removed, "/drinks/okf-uva.webp"]);

    const saved = structuredClone(before);
    delete saved.beverages[0].flavors[1].image;
    expect(unusedPhotos(deletablePhotos(sent, "production", primary), saved)).toEqual([removed]);
    // Not saved yet (or the save was refused): the menu still shows it.
    expect(unusedPhotos(deletablePhotos(sent, "production", primary), before)).toEqual([]);
  });
});
