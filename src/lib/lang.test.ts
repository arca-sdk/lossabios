import { describe, expect, it } from "vitest";

import { LANG_INIT_SCRIPT, LANG_STORAGE_KEY } from "./lang";

/** Runs the head's script as a browser would, and says what it wrote. */
function run({
  languages,
  search = "",
  stored = null,
  storage = true,
}: {
  languages: string[];
  search?: string;
  stored?: string | null;
  /** False for a browser that refuses `localStorage`. */
  storage?: boolean;
}) {
  const attributes: Record<string, string> = {};
  const saved: Record<string, string> = stored ? { [LANG_STORAGE_KEY]: stored } : {};
  const refuse = () => {
    throw new Error("refused");
  };
  const localStorage = storage
    ? {
        getItem: (key: string) => saved[key] ?? null,
        setItem: (key: string, value: string) => {
          saved[key] = value;
        },
      }
    : { getItem: refuse, setItem: refuse };
  new Function("document", "navigator", "location", "localStorage", LANG_INIT_SCRIPT)(
    {
      documentElement: {
        setAttribute: (name: string, value: string) => {
          attributes[name] = value;
        },
      },
    },
    { languages, language: languages[0] },
    { search },
    localStorage,
  );
  return { lang: attributes["data-lang"], saved: saved[LANG_STORAGE_KEY] };
}

describe("the language picked for a visitor", () => {
  it("follows the browser's languages", () => {
    expect(run({ languages: ["zh-TW", "en"] }).lang).toBe("zh");
    expect(run({ languages: ["zh-Hans-CN"] }).lang).toBe("zh");
    expect(run({ languages: ["es-AR", "es"] }).lang).toBe("es");
  });

  it("takes the first of them that is Spanish or Chinese", () => {
    expect(run({ languages: ["en-US", "zh-CN", "es"] }).lang).toBe("zh");
    expect(run({ languages: ["es-AR", "zh-TW"] }).lang).toBe("es");
  });

  it("is Spanish for everyone else", () => {
    expect(run({ languages: ["en-US", "pt-BR"] }).lang).toBe("es");
    expect(run({ languages: [] }).lang).toBe("es");
  });

  it("keeps the visitor's own choice over the browser's", () => {
    expect(run({ languages: ["zh-TW"], stored: "es" }).lang).toBe("es");
    expect(run({ languages: ["es-AR"], stored: "zh" }).lang).toBe("zh");
    // Something else in its place counts for nothing.
    expect(run({ languages: ["zh-TW"], stored: "fr" }).lang).toBe("zh");
  });

  it("obeys ?lang= in the address, and remembers it", () => {
    const asked = run({ languages: ["es-AR"], search: "?lang=zh", stored: "es" });
    expect(asked).toEqual({ lang: "zh", saved: "zh" });
    expect(run({ languages: ["zh-TW"], search: "?a=1&lang=es" }).lang).toBe("es");
    // Only the two it knows.
    expect(run({ languages: ["es-AR"], search: "?lang=zhx" }).lang).toBe("es");
    expect(run({ languages: ["zh-TW"], search: "?lang=fr" }).lang).toBe("zh");
  });

  it("still works where localStorage is refused", () => {
    expect(run({ languages: ["zh-TW"], storage: false }).lang).toBe("zh");
    expect(run({ languages: ["es"], search: "?lang=zh", storage: false }).lang).toBe("zh");
  });
});
