import { expect, it } from "vitest";
import { sharedHost } from "../convex/lib/domains";
import config from "../vercel.json";

// The static and ISR pages can be served before Start middleware runs.
// Exercise the host patterns in the deployment config alongside the app.
function edgeRedirect(host: string, path: string) {
  const matches = (condition: { type: string; value: string }) =>
    condition.type === "host" && new RegExp(condition.value).test(host);
  return config.redirects.find(
    (rule) =>
      new RegExp("^" + rule.source + "$").test(path) &&
      (rule.has ?? []).every(matches) &&
      !(rule.missing ?? []).some(matches),
  )?.destination;
}

it.each(["lossabios.com.ar", "www.lossabios.com.ar", "lossabios-preview-123.vercel.app"])(
  "keeps the original public pages on %s",
  (host) => {
    expect(sharedHost(host)).toBe(true);
    if (!host.endsWith(".vercel.app")) expect(edgeRedirect(host, "/")).toBe("/menu");
    for (const path of ["/menu", "/reserva", "/navidad"]) {
      expect(edgeRedirect(host, path)).toBeUndefined();
    }
  },
);

it.each(["norte.example", "menu.sur.example", "lossabios.com.ar.example"])(
  "keeps %s away from Los Sabios's cached HTML and preserves token paths",
  (host) => {
    expect(sharedHost(host)).toBe(false);
    expect(edgeRedirect(host, "/")).toBeUndefined();
    expect(edgeRedirect(host, "/menu")).toBe("/");
    expect(edgeRedirect(host, "/menu/")).toBe("/");
    expect(edgeRedirect(host, "/menu-isr")).toBe("/");
    expect(edgeRedirect(host, "/reserva")).toBe("/?vista=reserva");
    expect(edgeRedirect(host, "/reserva/")).toBe("/?vista=reserva");
    expect(edgeRedirect(host, "/navidad/index.html")).toBe("/?vista=navidad");
    expect(edgeRedirect(host, "/navidad")).toBe("/?vista=navidad");
    expect(edgeRedirect(host, "/navidad/pedido/token")).toBeUndefined();
    expect(edgeRedirect(host, "/reserva/cancelar/token")).toBeUndefined();
  },
);
