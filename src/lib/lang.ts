/**
 * The site's two languages: Spanish, and Chinese for the pages that have it
 * (/navidad and the banner that leads to it).
 *
 * The public pages are rendered once for everyone (prerendered, or kept by
 * Vercel: `lib/isr.ts`), in both languages, and a script in the page's head
 * (`LANG_INIT_SCRIPT`) picks the visitor's language before anything is
 * painted, as `data-lang` on `<html>`. From there:
 *
 *   - text on the page is written twice, as `<Es>` and `<Zh>`
 *     (`components/lang.tsx`), and CSS shows the one that applies
 *     (`styles.css`). No script has to run for it, so a Chinese reader never
 *     sees the Spanish first.
 *   - what can't be an element (a placeholder, an `aria-label`, a message
 *     put together in code) asks `useLang()`. That one follows once the
 *     page is live in the browser.
 */
import { useSyncExternalStore } from "react";

export type Lang = "es" | "zh";

/** Where the visitor's own choice is kept (`setLang`). */
export const LANG_STORAGE_KEY = "lossabios_lang";

/**
 * Picks the language and writes it on `<html data-lang>`. In order:
 *
 *   1. `?lang=zh` or `?lang=es` in the address (a QR code can ask for one),
 *      which is remembered like a choice;
 *   2. what the visitor chose before with the switch;
 *   3. the browser's languages, which follow the phone's or computer's: the
 *      first of them that is Spanish or Chinese;
 *   4. Spanish.
 *
 * It runs from the page's head, before React and outside the bundle, so it
 * is plain old JavaScript in a string.
 */
export const LANG_INIT_SCRIPT = `(function () {
  try {
    var key = ${JSON.stringify(LANG_STORAGE_KEY)};
    var lang = null;
    var asked = /[?&]lang=(es|zh)(&|$)/.exec(location.search);
    if (asked) {
      lang = asked[1];
      try { localStorage.setItem(key, lang); } catch (e) {}
    }
    if (!lang) {
      try { lang = localStorage.getItem(key); } catch (e) {}
    }
    if (lang !== "es" && lang !== "zh") {
      lang = "es";
      var spoken = navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language || ""];
      for (var i = 0; i < spoken.length; i++) {
        var code = String(spoken[i]).toLowerCase().slice(0, 2);
        if (code === "es" || code === "zh") { lang = code; break; }
      }
    }
    document.documentElement.setAttribute("data-lang", lang);
  } catch (e) {}
})();`;

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function currentLang(): Lang {
  return document.documentElement.dataset.lang === "zh" ? "zh" : "es";
}

/**
 * The visitor's language. On the server, and while the prerendered page
 * comes to life, it is Spanish.
 */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, currentLang, () => "es");
}

/** The visitor's own choice, kept for their next visit. */
export function setLang(lang: Lang) {
  document.documentElement.dataset.lang = lang;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Private windows may refuse: the choice holds for this visit.
  }
  for (const listener of listeners) listener();
}

/** Flips between the two. */
export function toggleLang() {
  setLang(currentLang() === "zh" ? "es" : "zh");
}
