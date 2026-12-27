// @vitest-environment jsdom
import { createContext, createElement, useContext } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/admin._authed._admin.index";
import { restaurantNow } from "../convex/lib/reservationRules";

const connecting = { isLoading: true, isAuthenticated: false };
const connected = { isLoading: false, isAuthenticated: true };
const Auth = createContext(connecting);
vi.mock("convex/react", async (original) => ({
  ...(await original<typeof import("convex/react")>()),
  useConvexAuth: () => useContext(Auth),
}));
vi.mock("@convex-dev/react-query", async (original) => ({
  ...(await original<typeof import("@convex-dev/react-query")>()),
  useConvexMutation: () => vi.fn(),
}));

const date = restaurantNow().date;
const booking = {
  _id: "booking",
  _creationTime: 1,
  name: "Ana",
  date,
  time: "12:00",
  people: 4,
  status: "confirmed",
  whatsappStatus: "skipped",
  repeats: [],
};
const event = { date, reason: "private_event", services: ["dinner"], note: "Fiesta" };
const upcoming = {
  kind: "upcoming",
  from: date,
  data: { bookings: [booking] },
  closures: [event],
};
const day = { kind: "day", date, data: { bookings: [booking] }, closure: null };

async function open(path: string, initialPage?: typeof day | typeof upcoming) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const root = createRootRoute({ beforeLoad: () => ({ initialPage, isPrimary: true }) });
  Object.assign(Route.options, { getParentRoute: () => root, path: "/admin" });
  const router = createRouter({
    routeTree: root.addChildren([Route]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  const queryFn = vi.fn(async ({ queryKey }) =>
    queryKey[1].startsWith("reservations:") ? { bookings: [{ ...booking, name: "Luz" }] } : [],
  );
  const client = new QueryClient({ defaultOptions: { queries: { queryFn } } });
  const page = (value: typeof connecting) =>
    createElement(
      Auth.Provider,
      { value },
      createElement(QueryClientProvider, { client }, createElement(RouterProvider, { router })),
    );
  const { rerender } = render(page(connecting));
  return { queryFn, client, setAuth: (value: typeof connecting) => rerender(page(value)) };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows the server list and events through authentication, then follows live results", async () => {
  const { queryFn, client, setAuth } = await open("/admin", upcoming);
  expect(screen.getByText("Ana")).toBeTruthy();
  expect(screen.getByText("Fiesta")).toBeTruthy();
  expect(screen.queryByText("Cargando…")).toBeNull();
  expect(queryFn).not.toHaveBeenCalled();
  expect(
    client
      .getQueryCache()
      .getAll()
      .every((q) => q.state.data === undefined),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
  const edit = screen.getByRole<HTMLButtonElement>("button", { name: "Modificar reserva" });
  expect(edit.disabled).toBe(true);

  setAuth(connected);
  expect(screen.getByText("Ana")).toBeTruthy();
  expect(await screen.findByText("Luz")).toBeTruthy();
  expect(screen.queryByText("Fiesta")).toBeNull();
  expect(edit.disabled).toBe(false);
  expect(queryFn).toHaveBeenCalledTimes(2);
});

it("shows a day without an event and drops its data if authentication fails", async () => {
  const { setAuth } = await open(`/admin?dia=${date}`, day);
  expect(screen.getByText("Ana")).toBeTruthy();
  expect(screen.queryByText("Cargando…")).toBeNull();
  setAuth({ isLoading: false, isAuthenticated: false });
  expect(screen.queryByText("Ana")).toBeNull();
  expect(screen.queryByText("Cargando…")).toBeNull();
  expect(screen.getByText("No se pudieron cargar las reservas")).toBeTruthy();
});

it.each([["/admin", upcoming], [`/admin?dia=${date}`, day]] as const)(
  "keeps a snapshot read-only at %s even after sign-in until the live rows arrive",
  async (path, snapshot) => {
    const { queryFn, setAuth } = await open(path, snapshot);
    queryFn.mockImplementation(() => new Promise(() => {}));
    setAuth(connected);
    fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
    for (const name of ["Modificar reserva", "Cancelar reserva"]) {
      expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
    }
  },
);

it.each([
  ["/admin", { ...upcoming, from: "2020-01-01" }],
  ["/admin?dia=2020-01-01", day],
  ["/admin", undefined],
] as const)("never shows a different date's data while connecting on %s", async (path, initial) => {
  await open(path, initial);
  expect(screen.queryByText("Ana")).toBeNull();
  expect(screen.getAllByText("Cargando…").length).toBeGreaterThan(0);
});
