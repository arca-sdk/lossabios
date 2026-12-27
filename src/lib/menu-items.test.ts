import { describe, expect, it } from "vitest";
import { DEFAULT_MENU } from "../../convex/lib/menu";
import { toDraft } from "./menu-draft";
import { searchMenu, updateEntry } from "./menu-items";

describe("searching the whole menu", () => {
  const draft = toDraft(DEFAULT_MENU);
  const results = (text: string) =>
    searchMenu(draft, text).map((match) =>
      match.section === "buffet" ? match.day : match.item.name,
    );

  it("matches partial words in any order across item, category and flavor", () => {
    expect(results("  MENta   limon  ")).toEqual(["Con Menta", "Con Menta y Jengibre"]);
    expect(results("SOJA ram")).toEqual(["Salsa de soja"]);
    expect(results("te VERDE")).toEqual([
      "Te verde",
      "Te verde con ciruela",
      "Te verde con ciruela verde",
    ]);
    expect(results("綠茶 ciruela")).toEqual(["Te verde con ciruela", "Te verde con ciruela verde"]);
    expect(results("蘆薈飲料")).toEqual(["Aloe Vera"]);
    expect(results("maracuya")).toEqual(["Maracuyá", "Maracuyá"]);
    expect(results("   ")).toEqual([]);
    expect(results("sin resultados")).toEqual([]);
  });

  it("doesn't list every flavor just because its parent or category matched", () => {
    expect(results("gaseosas")).toEqual(["Gaseosas y agua"]);
    expect(results("asiaticas")).toEqual(draft.asianBeverages.map((drink) => drink.name));
  });

  it("matches buffet days and the price type for the requested service", () => {
    expect(results("mierc buffet")).toEqual(["wed"]);
    expect(results("martes cerrado")).toEqual(["tue"]);
    expect(results("almuerzo kilo")).toEqual(["mon", "wed", "thu", "fri"]);
    expect(results("cena kilo")).toEqual([]);
  });

  it("removes only the selected flavor even when its name occurs in two drinks", () => {
    const [first, second] = searchMenu(draft, "mango");
    if (second.section === "buffet") throw new Error("Expected a flavor");
    const next = updateEntry(draft, second, "remove");
    expect(searchMenu(next, "mango")).toEqual([first]);
    expect(searchMenu(draft, "mango")).toEqual([first, second]);
  });
});
