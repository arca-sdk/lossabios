import { describe, expect, it } from "vitest";

import { DEFAULT_MENU } from "../../convex/lib/menu";
import {
  fromDraft,
  moveAt,
  newFlavor,
  removeAt,
  replaceAt,
  toDraft,
  withFlavorImage,
} from "./menu-draft";

describe("the menu as /admin/menu edits it", () => {
  it("comes back unchanged when nothing was edited", () => {
    expect(fromDraft(toDraft(DEFAULT_MENU))).toEqual(
      // `fromDraft` writes absent Chinese names and photos as `undefined`.
      JSON.parse(JSON.stringify(DEFAULT_MENU)),
    );
  });

  it("writes prices with dots, and reads them with or without", () => {
    const draft = toDraft(DEFAULT_MENU);
    expect(draft.ramen[0].individual).toBe("23.000");
    expect(draft.buffet.tue.lunch).toEqual({ kind: "closed", amount: "", takeoutAmount: "" });

    draft.ramen[0].individual = "24500";
    draft.planchas[0].price = "$ 29.000";
    const menu = fromDraft(draft);
    expect(menu?.ramen[0].individual).toBe(24_500);
    expect(menu?.planchas[0].price).toBe(29_000);
  });

  it("gives up on a price that isn't whole pesos", () => {
    const draft = toDraft(DEFAULT_MENU);
    draft.beverages[0].price = "5,50";
    expect(fromDraft(draft)).toBeUndefined();
  });

  it("only counts the prices the service's kind shows", () => {
    const draft = toDraft(DEFAULT_MENU);
    // Typed while it was by the kilo, then closed: not saved.
    draft.buffet.mon.lunch = { kind: "closed", amount: "oops", takeoutAmount: "" };
    // By the kilo has no take-away price.
    draft.buffet.wed.lunch = { kind: "weight", amount: "26.000", takeoutAmount: "oops" };
    // All you can eat without one.
    draft.buffet.sat.dinner = { kind: "flat", amount: "33.000", takeoutAmount: " " };
    const menu = fromDraft(draft);
    expect(menu?.buffet.mon.lunch).toEqual({ kind: "closed" });
    expect(menu?.buffet.wed.lunch).toEqual({ kind: "weight", amount: 26_000 });
    expect(menu?.buffet.sat.dinner).toEqual({ kind: "flat", amount: 33_000 });
  });

  it("gives every row a key of its own", () => {
    const draft = toDraft(DEFAULT_MENU);
    const keys = [
      ...draft.ramen,
      ...draft.planchas,
      ...draft.beverages,
      ...draft.beverages.flatMap((b) => b.flavors),
      newFlavor(),
    ].map((row) => row.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("drops a new flavor's empty Chinese name and photo", () => {
    const draft = toDraft(DEFAULT_MENU);
    draft.beverages[2].flavors = [{ ...newFlavor(), name: "Jazmín" }];
    expect(fromDraft(draft)?.beverages[2].flavors).toEqual([
      { name: "Jazmín", zh: undefined, image: undefined, outOfStock: false },
    ]);
  });
});

describe("an uploaded photo", () => {
  const photo = "https://abc123.public.blob.vercel-storage.com/menu/1b2c.webp";

  it("goes to its flavor, in whichever list it is now", () => {
    const draft = toDraft(DEFAULT_MENU);
    const flavor = draft.asianBeverages[1].flavors[3];
    // Moved up while the photo was on its way.
    draft.asianBeverages[1].flavors = moveAt(draft.asianBeverages[1].flavors, 3, -1);

    const next = withFlavorImage(draft, flavor.key, photo);
    expect(next.asianBeverages[1].flavors[2]).toEqual({ ...flavor, image: photo });
    expect(fromDraft(next)?.asianBeverages[1].flavors[2].image).toBe(photo);
    // Nothing else changes.
    expect(next.beverages).toEqual(draft.beverages);
    expect(next.asianBeverages[0]).toBe(draft.asianBeverages[0]);
  });

  it("changes nothing when its flavor was removed meanwhile", () => {
    const draft = toDraft(DEFAULT_MENU);
    expect(withFlavorImage(draft, newFlavor().key, photo)).toEqual(draft);
  });
});

describe("lists", () => {
  it("replace, remove and move an item", () => {
    expect(replaceAt(["a", "b", "c"], 1, "x")).toEqual(["a", "x", "c"]);
    expect(removeAt(["a", "b", "c"], 0)).toEqual(["b", "c"]);
    expect(moveAt(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moveAt(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
  });

  it("leave the ends where they are", () => {
    expect(moveAt(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(moveAt(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  });
});
