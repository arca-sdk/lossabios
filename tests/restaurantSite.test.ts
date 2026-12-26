// @vitest-environment jsdom
import { createElement } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/r.$slug";
import { Route as DomainRoute } from "@/routes/index";
import { api } from "../convex/_generated/api";

vi.mock("@/lib/site-host", () => ({ currentDomain: () => "norte.example" }));
import { newProfile } from "../convex/lib/restaurant";
import { EMPTY_MENU } from "../convex/lib/menu";
import { addDays, restaurantNow } from "../convex/lib/reservationRules";

const site = {
  ...newProfile("Restaurante Norte"),
  address: "Calle 123",
  whatsapp: "5491112345678",
  published: true,
  slug: "norte",
};

async function openSite(path: string, readClosures: () => Promise<unknown> = async () => []) {
  const custom = !path.startsWith("/r/");
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const mutation = vi.fn().mockResolvedValue({ reservationId: "abc" });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        queryFn: async ({ queryKey: [, name, args] }) => {
          expect(args).toMatchObject(
            custom && name === "restaurants:get" ? { domain: "norte.example" } : { slug: "norte" },
          );
          switch (name) {
            case "restaurants:get":
              return site;
            case "menu:get":
              return {
                ...EMPTY_MENU,
                planchas: [{ name: "Tofu Norte", price: 6800, outOfStock: false }],
              };
            case "bookingClosures:listUpcoming":
              return readClosures();
            case "notices:current":
              return [];
            case "reservations:confirmation":
              return { whatsappStatus: "not_configured" };
            default:
              throw new Error(String(name));
          }
        },
      },
    },
  });
  const context = { queryClient, convexClient: { mutation } };
  const root = createRootRouteWithContext<typeof context>()({});
  Object.assign(Route.options, { getParentRoute: () => root, path: "/r/$slug" });
  Object.assign(DomainRoute.options, { getParentRoute: () => root, path: "/" });
  const router = createRouter({
    context,
    routeTree: root.addChildren([Route, DomainRoute]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(
    createElement(QueryClientProvider, {
      client: queryClient,
      children: createElement(RouterProvider, { router }),
    }),
  );
  return { mutation, queryClient };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("renders the restaurant's brand, contact and menu with scoped navigation", async () => {
  await openSite("/r/norte");
  expect(await screen.findByText("Tofu Norte")).toBeTruthy();
  expect(screen.getByRole("heading", { name: site.name })).toBeTruthy();
  expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe(
    "https://wa.me/" + site.whatsapp,
  );
  expect(screen.getByRole("link", { name: "Reservar" }).getAttribute("href")).toBe(
    "/r/norte?vista=reserva",
  );
  expect(screen.queryByText(/Los Sabios|Navidad/)).toBeNull();
});

it("submits the booking to the restaurant in the link and gives the right contact", async () => {
  const { mutation } = await openSite("/r/norte?vista=reserva");
  const date = addDays(restaurantNow().date, 1);
  fireEvent.change(await screen.findByLabelText("Fecha"), { target: { value: date } });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "12:00" } });
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("WhatsApp"), { target: { value: "1128845383" } });
  const confirm = screen.getByRole("button", { name: "Confirmar reserva" });
  await waitFor(() => expect(confirm.hasAttribute("disabled")).toBe(false));
  fireEvent.click(confirm);
  expect(await screen.findByText("Reserva confirmada")).toBeTruthy();
  expect(mutation).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ slug: "norte", date, time: "12:00", name: "Ana" }),
  );
  expect(await screen.findByText(/Tu reserva quedó guardada/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /Consultar o cancelar/ }).getAttribute("href")).toBe(
    "https://wa.me/" + site.whatsapp,
  );
});

it("lets guests retry a failed availability check without losing their details", async () => {
  const read = vi.fn().mockRejectedValue(new Error("Offline"));
  const { mutation } = await openSite("/?vista=reserva", read);
  const date = addDays(restaurantNow().date, 1);
  fireEvent.change(await screen.findByLabelText("Fecha"), { target: { value: date } });
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "12:00" } });
  const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar reserva" });
  const retry = await screen.findByRole("button", { name: "Reintentar" });
  expect(confirm.disabled).toBe(true);
  expect(screen.queryByText(/Verificando horarios/)).toBeNull();
  read.mockResolvedValue([]);
  fireEvent.click(retry);
  await waitFor(() => expect(confirm.disabled).toBe(false));
  expect(screen.getByDisplayValue("Ana")).toBeTruthy();
  expect(mutation).not.toHaveBeenCalled();
});

it("doesn't silently reselect a time after a live closure is lifted", async () => {
  const { queryClient } = await openSite("/r/norte?vista=reserva");
  const from = restaurantNow().date;
  const date = addDays(from, 1);
  const key = convexQuery(api.bookingClosures.listUpcoming, { slug: site.slug, from }).queryKey;
  fireEvent.change(await screen.findByLabelText("Fecha"), { target: { value: date } });
  const time = screen.getByRole<HTMLSelectElement>("combobox");
  fireEvent.change(time, { target: { value: "12:00" } });
  expect(time.value).toBe("12:00");
  queryClient.setQueryData(key, [{ date, services: ["lunch"], reason: "private_event" }]);
  await waitFor(() => expect(time.value).toBe(""));
  queryClient.setQueryData(key, []);
  await screen.findByRole("option", { name: "12:00" });
  expect(time.value).toBe("");
});

it("rolls an untouched booking date forward at restaurant midnight", async () => {
  vi.setSystemTime(new Date("2026-12-20T02:59:55Z"));
  const intervals = vi.spyOn(globalThis, "setInterval");
  await openSite("/?vista=reserva");
  const date = await screen.findByLabelText<HTMLInputElement>("Fecha");
  expect(date.value).toBe("2026-12-19");
  vi.setSystemTime(new Date("2026-12-20T03:00:10Z"));
  await act(async () => {
    for (const [tick, ms] of intervals.mock.calls) if (ms === 30_000 && typeof tick === "function") tick();
  });
  expect(date.value).toBe("2026-12-20");
});

it("keeps a custom domain at the root for the menu and the booking form", async () => {
  await openSite("/");
  expect(await screen.findByText("Tofu Norte")).toBeTruthy();
  const link = screen.getByRole("link", { name: "Reservar" });
  expect(link.getAttribute("href")).toBe("/?vista=reserva");
  fireEvent.click(link);
  expect(await screen.findByLabelText("Fecha")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Menú" }).getAttribute("href")).toBe("/");
});
