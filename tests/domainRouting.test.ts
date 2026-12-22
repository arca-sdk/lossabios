import { afterEach, expect, it, vi } from "vitest";
import { sharedHost } from "../convex/lib/domains";
import { currentDomain } from "../src/lib/site-host";
import config from "../vercel.json";

// Exercise both callbacks normally selected by the TanStack Start compiler.
const { requestHost } = vi.hoisted(() => ({ requestHost: vi.fn() }));
vi.mock("@tanstack/react-start/server", () => ({ getRequestHost: requestHost }));
vi.mock("@tanstack/react-start", () => ({
  createIsomorphicFn: () => ({
    server: (server: () => string | undefined) => ({
      client: (client: typeof server) => () => typeof window === "undefined" ? server() : client(),
    }),
  }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  ["dev.example:8443", true, undefined],
  ["dev.example:8444", true, "dev.example"],
  ["norte.example", true, "norte.example"],
  ["dev.example:8443", false, "dev.example"],
] as const)("resolves %s consistently on server and client with dev=%s", (host, dev, expected) => {
  vi.stubEnv("DEV", dev);
  vi.stubEnv("DEV_PUBLIC_ORIGIN", "https://dev.example:8443");
  requestHost.mockReturnValue(host);
  expect(currentDomain()).toBe(expected);
  vi.stubGlobal("window", { location: new URL("https://" + host) });
  expect(currentDomain()).toBe(expected);
});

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
