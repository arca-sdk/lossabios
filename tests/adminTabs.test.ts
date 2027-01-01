// @vitest-environment jsdom
import { createContext, createElement, useContext } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { QueryClient, QueryClientProvider, type QueryFunctionContext } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route as Guard } from "@/routes/admin._authed";
import { Route as Shell } from "@/routes/admin._authed._admin";
import { Route as Bookings } from "@/routes/admin._authed._admin.index";
import { Route as Closures } from "@/routes/admin._authed._admin.cierres";
import { Route as Orders } from "@/routes/admin._authed._admin.navidad";
import { Route as Menu } from "@/routes/admin._authed._admin.menu";
import { Route as Notices } from "@/routes/admin._authed._admin.avisos";
import { Route as Members } from "@/routes/admin._authed._admin.members.$";
import { Route as Integrations } from "@/routes/admin._authed._admin.integrations";
import { Route as Site } from "@/routes/admin._authed._admin.restaurant";
import { api } from "../convex/_generated/api";
import { EMPTY_MENU } from "../convex/lib/menu";
import { newProfile } from "../convex/lib/restaurant";
import { restaurantNow } from "../convex/lib/reservationRules";

const { getAuthState, convex, listPendingMembers, removePendingMember } = vi.hoisted(() => ({
  getAuthState: vi.fn(),
  convex: { watchQuery: vi.fn() },
  listPendingMembers: vi.fn(),
  removePendingMember: vi.fn(),
}));
const staff = {
  userId: "user_1",
  sessionId: "session_1",
  orgId: "org_1",
  orgRole: "org:member",
  isLoaded: true,
  isAuthenticated: true,
  isLoading: false,
  isRefreshing: false,
  hasEverConnected: true,
  isWebSocketConnected: true,
  connectionRetries: 0,
};
const Session = createContext(staff);
const saveSettings = vi.fn();
const saveNotice = vi.fn();
const removeNotice = vi.fn();
const saveClosure = vi.fn();
const removeClosure = vi.fn();
const softDeleteClosure = vi.fn();
const restoreClosure = vi.fn();
vi.mock("#/server/functions", () => ({ getAuthState, listPendingMembers, removePendingMember }));
vi.mock("@/components/restaurant-switcher", () => ({ RestaurantSwitcher: () => null }));
vi.mock("@clerk/tanstack-react-start", () => ({
  UserButton: () => null,
  OrganizationProfile: () => null,
  useAuth: () => useContext(Session),
  useOrganization: () => ({ organization: { name: "Centro" } }),
}));
vi.mock("convex/react", async (original) => ({
  ...(await original<typeof import("convex/react")>()),
  useConvex: () => convex,
  useAction: () => saveSettings,
  useConvexAuth: () => useContext(Session),
  useConvexConnectionState: () => useContext(Session),
}));
vi.mock("@convex-dev/react-query", async (original) => ({
  ...(await original<typeof import("@convex-dev/react-query")>()),
  useConvexMutation: (fn: FunctionReference<"mutation">) =>
    ({
      "notices:save": saveNotice,
      "notices:remove": removeNotice,
      "bookingClosures:save": saveClosure,
      "bookingClosures:remove": removeClosure,
      "bookingClosures:softDelete": softDeleteClosure,
      "bookingClosures:restore": restoreClosure,
    }[getFunctionName(fn)] ?? vi.fn()),
}));

const member = {
  orgId: staff.orgId,
  role: "member",
  isPrimary: true,
  site: null,
  name: null,
  address: null,
  whatsappReady: false,
};

async function open(
  access = member,
  session = staff,
  entry?: { path: string; initialPage: unknown },
  now = "2026-12-26T01:30:00Z",
) {
  // Already the next day in UTC, still the 25th at the restaurant.
  vi.setSystemTime(new Date(now));
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  getAuthState.mockResolvedValue({
    ...access,
    userId: staff.userId,
    isAdmin: access.role === "admin",
    hasAccess: true,
    initialPage: entry?.initialPage ?? {
      kind: "upcoming",
      from: restaurantNow().date,
      data: { bookings: [] },
      closures: [],
    },
  });
  const root = createRootRoute();
  const admin = createRoute({ getParentRoute: () => root, path: "/admin" });
  const denied = createRoute({
    getParentRoute: () => admin,
    path: "no-access",
    component: () => "Sin acceso",
  });
  Object.assign(Guard.options, { getParentRoute: () => admin, id: "/_authed" });
  Object.assign(Shell.options, { getParentRoute: () => Guard, id: "/_admin" });
  const pages = [
    [Bookings, "/"],
    [Closures, "/cierres"],
    [Orders, "/navidad"],
    [Menu, "/menu"],
    [Notices, "/avisos"],
    [Members, "/members/$"],
    [Integrations, "/integrations"],
    [Site, "/restaurant"],
  ] as const;
  for (const [route, path] of pages) {
    Object.assign(route.options, { getParentRoute: () => Shell, path });
  }
  const tabs = Shell.addChildren(pages.map(([route]) => route));
  const router = createRouter({
    routeTree: root.addChildren([admin.addChildren([Guard.addChildren([tabs]), denied])]),
    history: createMemoryHistory({ initialEntries: [entry?.path ?? "/admin"] }),
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });
  const queryFn = vi.fn(async ({ queryKey: [, name] }: QueryFunctionContext) => {
    switch (name) {
      case "access:adminAccess":
        return access;
      case "reservations:listUpcoming":
        return { bookings: [] };
      case "reservations:listForDay":
        return { bookings: [], truncated: false };
      case "bookingClosures:forDay":
        return null;
      case "bookingClosures:history":
      case "bookingClosures:trash":
        return { entries: [], nextBefore: null };
      case "menu:forStaff":
        return { content: EMPTY_MENU, version: 0, updatedAt: null };
      default:
        return [];
    }
  });
  const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
  await router.load();
  const preload = vi.spyOn(router, "preloadRoute");
  const page = (value: typeof staff) =>
    createElement(
      Session.Provider,
      { value },
      createElement(QueryClientProvider, { client }, createElement(RouterProvider, { router })),
    );
  const { rerender } = render(page(session));
  return {
    router,
    client,
    queryFn,
    preload,
    setSession: (value: typeof staff) => rerender(page(value)),
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const connecting = { ...staff, isLoading: true, isAuthenticated: false };

it.each([
  ["menu", { kind: "menu", data: { content: EMPTY_MENU, version: 1 } }, "Tenedor libre y comida por peso"],
  ["cierres", { kind: "closures", from: "2026-12-25", data: [] }, "No hay cierres programados."],
  ["avisos", { kind: "notices", from: "2026-12-25", data: [] }, "No hay avisos."],
  ["navidad", { kind: "orders", data: [] }, "Todavía no hay pedidos."],
  ["integrations", { kind: "integrations", data: { orgId: staff.orgId, canSave: false } }, "Integraciones"],
  ["restaurant", { kind: "site", data: { profile: newProfile("Centro") } }, "Sitio del restaurante"],
] as const)("shows the requested %s page until Convex connects and clears it on rejection", async (path, initialPage, content) => {
  const session = { ...connecting, orgRole: "org:admin" };
  const { queryFn, setSession, client } = await open(
    { ...member, role: "admin", isPrimary: false },
    session,
    { path: "/admin/" + path, initialPage },
  );
  expect(screen.getAllByText(content).length).toBeGreaterThan(0);
  expect(screen.queryByText("Cargando…")).toBeNull();
  expect(queryFn).not.toHaveBeenCalled();
  expect(client.getQueryCache().getAll().every((q) => q.state.data === undefined)).toBe(true);
  setSession({ ...session, isLoading: false });
  expect(screen.getByRole("alert").textContent).toContain("No se pudo verificar tu sesión.");
  expect(screen.queryByText(content)).toBeNull();
});

it.each(["org:member", "org:viewer"])("hides owner settings when Clerk changes the role to %s", async (orgRole) => {
  const { setSession } = await open(
    { ...member, role: "admin", isPrimary: false },
    { ...connecting, orgRole: "org:admin" },
    { path: "/admin/restaurant", initialPage: { kind: "site", data: { profile: newProfile("Centro") } } },
  );
  expect(screen.getByText("Sitio del restaurante")).toBeTruthy();
  setSession({ ...connecting, orgRole });
  expect(screen.getByText(/Cambió tu sesión/)).toBeTruthy();
  expect(screen.queryByText("Sitio del restaurante")).toBeNull();
});

it("closes an owner page when the live access check reports a demotion", async () => {
  const access = { ...member, role: "admin", isPrimary: false };
  const { client } = await open(access, { ...staff, orgRole: "org:admin" });
  const key = convexQuery(api.access.adminAccess, {}).queryKey;
  const settings = convexQuery(api.restaurants.forStaff, {}).queryKey;
  await waitFor(() => expect(client.getQueryData(settings)).toBeDefined());
  client.setQueryData(settings, { profile: newProfile("Centro") });
  fireEvent.click(screen.getByRole("link", { name: "Sitio" }));
  await screen.findByText("Sitio del restaurante");
  client.setQueryData(key, { ...access, role: "member" });
  await screen.findByText(/Cambió tu sesión/);
  expect(screen.queryByText("Sitio del restaurante")).toBeNull();
  await waitFor(() => expect(client.getQueryState(settings)).toBeUndefined());
});

it("keeps the preloaded menu read-only until live menu data arrives", async () => {
  const { setSession } = await open(member, connecting, {
    path: "/admin/menu",
    initialPage: { kind: "menu", data: { content: EMPTY_MENU, version: 1, updatedAt: null } },
  });
  const monday = () => screen.getByRole("button", { name: /Lunes/ });
  expect(monday().matches(":disabled")).toBe(true);
  setSession(staff);
  await waitFor(() => expect(monday().matches(":disabled")).toBe(false));
  fireEvent.click(monday());
  expect(await screen.findByRole("dialog")).toBeTruthy();
});

it.each([
  ["/admin", "Agregar reserva", "Agregar una reserva"],
  ["/admin/navidad", "Agregar pedido", "Agregar un pedido"],
])("opens the form on the first tap at %s without requiring a hover", async (path, button, dialog) => {
  await open(member, staff, { path, initialPage: undefined });
  fireEvent.click(await screen.findByRole("button", { name: button }));
  expect(await screen.findByRole("dialog", { name: dialog }, { timeout: 3000 })).toBeTruthy();
});

it("waits for live orders before offering payment actions", async () => {
  const order = {
    _id: "order", _creationTime: 1, name: "Luz", number: 1, phone: "5491112345678",
    pickup: { date: "2026-12-25", time: "15:00" }, lines: [], total: 123,
    paymentMethod: "transfer", paymentStatus: "unpaid", status: "active",
  };
  const { client, setSession } = await open(member, connecting, {
    path: "/admin/navidad", initialPage: { kind: "orders", data: [order] },
  });
  expect(screen.getByText(/#1 · Luz/)).toBeTruthy();
  expect(screen.queryByText("Recibí el pago")).toBeNull();
  setSession(staff);
  await screen.findByText("Todavía no hay pedidos.");
  client.setQueryData(convexQuery(api.christmasOrders.list, {}).queryKey, [order]);
  expect(await screen.findByText("Recibí el pago")).toBeTruthy();
});

it("warms all orders on intent outside the season and releases them with the session", async () => {
  const { client, queryFn, setSession } = await open(member, staff, undefined, "2027-01-03T12:00Z");
  const orders = convexQuery(api.christmasOrders.list, {}).queryKey;
  await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(5));
  expect(client.getQueryState(orders)).toBeUndefined();
  const link = screen.getByRole("link", { name: "Navidad" });
  fireEvent.touchStart(link);
  await waitFor(() => expect(client.getQueryData(orders)).toEqual([]));
  fireEvent.click(link);
  await screen.findByText("Todavía no hay pedidos.");
  fireEvent.click(screen.getByRole("link", { name: "Reservas" }));
  await screen.findByText("No hay reservas de hoy en adelante.");
  expect(client.getQueryCache().find({ queryKey: orders })?.getObserversCount()).toBe(1);
  expect(queryFn).toHaveBeenCalledTimes(6);
  setSession({ ...staff, orgId: "org_2" });
  await waitFor(() => expect(client.getQueryState(orders)).toBeUndefined());
});

it("opens all five staff tabs from live data without another access or list request", async () => {
  const { queryFn, client, preload } = await open();
  const from = restaurantNow().date;
  await waitFor(() =>
    expect(client.getQueryData(convexQuery(api.menu.forStaff, {}).queryKey)).toBeTruthy(),
  );
  expect(queryFn.mock.calls.map(([{ queryKey }]) => queryKey.slice(1))).toEqual(
    expect.arrayContaining([
      ["access:adminAccess", {}],
      ["reservations:listUpcoming", { from }],
      ["bookingClosures:list", { from }],
      ["christmasOrders:list", {}],
      ["menu:forStaff", {}],
      ["notices:list", { from }],
    ]),
  );
  expect(queryFn).toHaveBeenCalledTimes(6);
  expect(preload.mock.calls.map(([options]) => options.to)).toEqual([
    "/admin",
    "/admin/cierres",
    "/admin/navidad",
    "/admin/menu",
  ]);
  // A cold request would leave the tab stuck on "Cargando…".
  getAuthState.mockImplementation(() => new Promise(() => {}));
  queryFn.mockImplementation(() => new Promise(() => {}));
  for (const [name, content] of [
    ["Menú", "Tenedor libre y comida por peso"],
    ["Cierres y avisos", "No hay cierres programados."],
    ["Avisos", "No hay avisos."],
    ["Cierres", "No hay cierres programados."],
    ["Navidad", "Todavía no hay pedidos."],
    ["Reservas", "No hay reservas de hoy en adelante."],
    ["Menú", "Asiáticas"],
  ]) {
    // A mobile tap used to run the guard for both intent and navigation.
    const link = screen.getByRole("link", { name });
    fireEvent.touchStart(link);
    fireEvent.click(link);
    await screen.findByText(content);
    expect(screen.queryByText("Cargando…")).toBeNull();
  }
  expect(getAuthState).toHaveBeenCalledTimes(1);
  expect(queryFn).toHaveBeenCalledTimes(6);
});

it("warns immediately when offline and keeps the warning across tabs until Convex catches up", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const { queryFn, setSession } = await open();
  await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(6));
  expect(screen.queryByRole("alert")).toBeNull();

  online.mockReturnValue(false);
  fireEvent(window, new Event("offline"));
  const warning = screen.getByRole("alert");
  expect(warning.textContent).toContain("Sin conexión.");
  expect(warning.textContent).toContain("Los datos pueden estar desactualizados.");
  fireEvent.click(screen.getByRole("link", { name: "Menú" }));
  await screen.findByText("Tenedor libre y comida por peso");
  expect(screen.getByRole("alert")).toBe(warning);

  setSession({ ...staff, isWebSocketConnected: false, connectionRetries: 1 });
  online.mockReturnValue(true);
  fireEvent(window, new Event("online"));
  expect(screen.getByRole("alert")).toBe(warning);
  setSession({ ...staff, connectionRetries: 1 });
  expect(screen.getByRole("alert")).toBe(warning);
  setSession({ ...staff, isRefreshing: true });
  expect(screen.getByRole("alert")).toBe(warning);
  setSession(staff);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(getAuthState).toHaveBeenCalledTimes(1);
  expect(queryFn).toHaveBeenCalledTimes(6);
});

it("keeps the offline warning until the still-open socket answers after going online", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const unsubscribe = vi.fn();
  const onUpdate = vi.fn<(callback: () => void) => () => void>().mockReturnValue(unsubscribe);
  convex.watchQuery.mockReturnValue({ onUpdate });
  const { queryFn } = await open();
  await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(6));

  online.mockReturnValue(false);
  fireEvent(window, new Event("offline"));
  const warning = screen.getByRole("alert");
  expect(convex.watchQuery).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  fireEvent(window, new Event("online"));
  expect(screen.getByRole("alert")).toBe(warning);
  expect(onUpdate).toHaveBeenCalledTimes(1);
  act(() => onUpdate.mock.calls[0][0]());
  expect(screen.queryByRole("alert")).toBeNull();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it("ignores short socket reconnects and warns on sustained loss even with internet", async () => {
  const { setSession, queryFn } = await open();
  await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(6));
  vi.useFakeTimers();
  const lost = { ...staff, isWebSocketConnected: false };
  setSession(lost);
  act(() => vi.advanceTimersByTime(500));
  expect(screen.queryByRole("alert")).toBeNull();
  setSession(staff);
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole("alert")).toBeNull();

  setSession(lost);
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByRole("alert")).toBeTruthy();
  setSession(staff);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("gives the initial connection time to open but warns if it stalls", async () => {
  vi.useFakeTimers();
  const connecting = { ...staff, isLoading: true, isAuthenticated: false };
  const { setSession, queryFn } = await open(member, {
    ...connecting,
    hasEverConnected: false,
    isWebSocketConnected: false,
  });
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole("alert")).toBeNull();
  setSession(connecting);
  act(() => vi.advanceTimersByTime(7000));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.getByText("No hay reservas de hoy en adelante.")).toBeTruthy();
  expect(queryFn).not.toHaveBeenCalled();
  setSession(staff);
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([{ orgId: "org_2" }, { userId: "user_2" }])(
  "only warms the signed-in session and drops its tab data on a change to %j",
  async (change) => {
    const { client, queryFn, setSession } = await open(member, {
      ...staff,
      isLoading: true,
      isAuthenticated: false,
    });
    expect(screen.getByText("No hay reservas de hoy en adelante.")).toBeTruthy();
    expect(queryFn).not.toHaveBeenCalled();
    expect(getAuthState).toHaveBeenCalledTimes(1);
    setSession(staff);
    const orders = convexQuery(api.christmasOrders.list, {}).queryKey;
    const bookings = convexQuery(api.reservations.listUpcoming, {
      from: restaurantNow().date,
    }).queryKey;
    await waitFor(() => expect(client.getQueryData(orders)).toEqual([]));
    expect(client.getQueryData(bookings)).toEqual({ bookings: [] });
    setSession({ ...staff, ...change });
    expect(screen.getByText(/Cambió tu sesión/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Menú" })).toBeNull();
    await waitFor(() => {
      expect(client.getQueryData(orders)).toBeUndefined();
      expect(client.getQueryData(bookings)).toBeUndefined();
    });
  },
);

it.each([true, false])(
  "only warms the owner's available settings (primary %s)",
  async (isPrimary) => {
    const { client } = await open(
      { ...member, role: "admin", isPrimary },
      { ...staff, orgRole: "org:admin" },
    );
    const settings = convexQuery(api.integrations.settings, {}).queryKey;
    const site = convexQuery(api.restaurants.forStaff, {}).queryKey;
    await waitFor(() => expect(client.getQueryData(settings)).toEqual([]));
    expect(client.getQueryData(site)).toEqual(isPrimary ? undefined : []);
    expect(getAuthState).toHaveBeenCalledTimes(1);
  },
);

it("keeps a settings draft tied to the version staff actually edited", async () => {
  const { client } = await open({ ...member, role: "admin" }, { ...staff, orgRole: "org:admin" });
  const key = convexQuery(api.integrations.settings, {}).queryKey;
  await waitFor(() => expect(client.getQueryState(key)?.status).toBe("success"));
  const settings = (version: number, descriptor: string) => ({
    orgId: staff.orgId, version, canSave: true, payment: { descriptor, hasToken: true, hasSecret: true },
  });
  client.setQueryData(key, settings(1, "Centro"));
  fireEvent.click(screen.getByRole("link", { name: "Integraciones" }));
  const field = await screen.findByDisplayValue("Centro");
  fireEvent.change(field, { target: { value: "Mi cambio" } });
  client.setQueryData(key, settings(2, "Norte"));
  const discard = await screen.findByRole("button", { name: "Descartar mis cambios" });
  fireEvent.submit(field.closest("form")!);
  expect(saveSettings).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("Mi cambio")).toBeTruthy();
  fireEvent.click(discard);
  expect(screen.getByDisplayValue("Norte")).toBeTruthy();
});

it("reuses pending members only in this session and refreshes after a removal", async () => {
  const owner = { ...staff, orgRole: "org:admin" };
  const { setSession } = await open({ ...member, role: "admin" }, owner);
  listPendingMembers.mockResolvedValue([{ email: "ana@example.com", addedAt: 0 }]);
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByRole("link", { name: "Equipo" }));
    await screen.findByText("ana@example.com");
    if (i === 0) {
      fireEvent.click(screen.getByRole("link", { name: "Reservas" }));
      await screen.findByText("No hay reservas de hoy en adelante.");
    }
  }
  expect(listPendingMembers).toHaveBeenCalledTimes(1);
  listPendingMembers.mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Quitar" }));
  await waitFor(() => expect(screen.queryByText("ana@example.com")).toBeNull());
  expect(listPendingMembers).toHaveBeenCalledTimes(2);
  setSession({ ...owner, sessionId: "session_2" });
  await waitFor(() => expect(listPendingMembers).toHaveBeenCalledTimes(3));
});

it("uses live restaurant changes and falls back to the server if access is lost", async () => {
  const { client, router } = await open();
  const key = convexQuery(api.access.adminAccess, {}).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual(member));
  client.setQueryData(key, { ...member, name: "Norte", whatsappReady: true });
  const menu = convexQuery(api.menu.forStaff, {}).queryKey;
  await waitFor(() => expect(client.getQueryData(menu)).toBeTruthy());
  fireEvent.click(screen.getByRole("link", { name: "Menú" }));
  await screen.findByText("Tenedor libre y comida por peso");
  expect(router.state.matches.at(-1)?.context).toMatchObject({
    restaurantName: "Norte",
    whatsappReady: true,
    initialPage: undefined,
  });
  expect(getAuthState).toHaveBeenCalledTimes(1);

  client.setQueryData(key, null);
  const orders = convexQuery(api.christmasOrders.list, {}).queryKey;
  await screen.findByText(/Cambió tu sesión/);
  expect(screen.queryByText("Tenedor libre y comida por peso")).toBeNull();
  await waitFor(() => expect(client.getQueryData(orders)).toBeUndefined());
  getAuthState.mockResolvedValue({ ...staff, hasAccess: false });
  await act(() => router.navigate({ to: "/admin/avisos" }));
  expect(await screen.findByText("Sin acceso")).toBeTruthy();
  expect(getAuthState).toHaveBeenCalledTimes(2);
});

it.each([{ isRefreshing: true }, { orgRole: "org:admin" }])(
  "rechecks access when the active token or role changes to %j",
  async (change) => {
    const { queryFn, setSession } = await open();
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(6));
    setSession({ ...staff, ...change });
    getAuthState.mockResolvedValue({ ...staff, hasAccess: false });
    fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
    expect(await screen.findByText("Sin acceso")).toBeTruthy();
    expect(getAuthState).toHaveBeenCalledTimes(2);
  },
);

it("keeps earlier days of an ongoing private event out of upcoming reservations", async () => {
  const { client } = await open();
  const key = convexQuery(api.bookingClosures.list, { from: restaurantNow().date }).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual([]));
  client.setQueryData(key, ["2026-12-24", "2026-12-25"].map((date) => ({
    _id: date, date, services: ["lunch"], reason: "private_event", note: "Fiesta",
  })));
  expect(await screen.findAllByText("Fiesta")).toHaveLength(1);
});

it("uses live upcoming data for covered days and releases exact queries when leaving a past day", async () => {
  const { client, router, queryFn } = await open();
  const from = restaurantNow().date;
  const upcoming = convexQuery(api.reservations.listUpcoming, { from }).queryKey;
  const closures = convexQuery(api.bookingClosures.list, { from }).queryKey;
  await waitFor(() => expect(client.getQueryData(closures)).toEqual([]));
  const booking = {
    _id: "a", _creationTime: 1, name: "Luz", date: from, time: "12:00", people: 3,
    status: "confirmed", whatsappStatus: "skipped", repeats: [],
  };
  client.setQueryData(upcoming, { bookings: [booking], missingFrom: null });
  await screen.findByText("Luz");
  queryFn.mockClear();
  fireEvent.click(screen.getByRole("link", { name: "Por día" }));
  await screen.findByRole("button", { name: "Día siguiente" });
  expect(screen.getByText("Luz")).toBeTruthy();
  expect(screen.queryByText("Cargando…")).toBeNull();
  client.setQueryData(closures, [
    { date: from, reason: "private_event", services: ["dinner"], note: "Fiesta" },
  ]);
  await screen.findByText("Fiesta");
  client.setQueryData(upcoming, { bookings: [], missingFrom: null });
  await waitFor(() => expect(screen.queryByText("Luz")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Día siguiente" }));
  await waitFor(() => expect(screen.queryByText("Fiesta")).toBeNull());
  expect(screen.getAllByText("Sin reservas.")).toHaveLength(2);
  expect(queryFn).not.toHaveBeenCalled();

  const date = "2026-12-24";
  await act(() => router.navigate({ to: "/admin", search: { dia: date } }));
  const day = convexQuery(api.reservations.listForDay, { date }).queryKey;
  const event = convexQuery(api.bookingClosures.forDay, { date }).queryKey;
  await waitFor(() => expect(client.getQueryData(event)).toBeNull());
  expect(client.getQueryData(day)).toEqual({ bookings: [], truncated: false });
  fireEvent.click(screen.getByRole("link", { name: "Próximas" }));
  await waitFor(() => {
    expect(client.getQueryState(day)).toBeUndefined();
    expect(client.getQueryState(event)).toBeUndefined();
  });
  expect(getAuthState).toHaveBeenCalledTimes(1);
});

it("stops showing loading and empty summaries when the selected day fails", async () => {
  const { queryFn, router } = await open();
  await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(6));
  queryFn.mockRejectedValue(new Error("Unavailable"));
  await act(() => router.navigate({ to: "/admin", search: { dia: "2026-12-24" } }));
  await screen.findByText("No se pudieron cargar las reservas");
  expect(screen.queryAllByText("Cargando…")).toHaveLength(0);
  expect(screen.queryAllByText("Sin reservas.")).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Hoy" })).toBeTruthy();
});

async function openNotices() {
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  fireEvent.click(await screen.findByRole("link", { name: "Avisos" }));
  await screen.findByText("Avisos en el sitio");
}

const vacationDays = ["2026-12-28", "2026-12-30", "2026-12-31"].map((date) => ({
  _id: date, date, services: ["lunch", "dinner"], reason: "vacation", note: "Solo equipo",
}));

const publicNotice = {
  _id: "vacation",
  message: "Vacaciones de verano",
  display: "popup",
  startDate: "2026-12-25",
  endDate: "2026-12-31",
};

async function openClosures(linked = true) {
  const { client, router } = await open();
  const from = restaurantNow().date;
  const daysKey = convexQuery(api.bookingClosures.list, { from }).queryKey;
  const noticesKey = convexQuery(api.notices.list, { from }).queryKey;
  await waitFor(() => expect(client.getQueryData(noticesKey)).toEqual([]));
  client.setQueryData(daysKey, vacationDays.map((day) => ({
    ...day, noticeId: linked ? publicNotice._id : undefined,
  })));
  client.setQueryData(noticesKey, [publicNotice]);
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByRole("button", { name: "Editar cierre" });
  return { client, router, daysKey, noticesKey };
}

it("edits and previews the original vacation notice from the Avisos tab without changing its dates or short text", async () => {
  const { client } = await open();
  const key = convexQuery(api.notices.list, { from: restaurantNow().date }).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual([]));
  const notice = {
    message: "Del lunes 28 de diciembre al martes 5 de enero estamos cerrados por vacaciones",
    shortMessage: "Cerrado por vacaciones",
    startDate: "2026-12-28",
    endDate: "2027-01-05",
  };
  client.setQueryData(key, [{ ...notice, _id: "aviso" }]);
  await openNotices();
  await screen.findByText(notice.message);
  expect(screen.getByText(/Este aviso no bloquea reservas/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Vista previa" }));
  expect(screen.getByRole("dialog", { name: "Vista previa del banner" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Editar" }));
  expect(screen.getByRole("radio", { name: "Banner", checked: true })).toBeTruthy();
  expect(screen.getByDisplayValue(notice.shortMessage)).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Ventana emergente" }));
  expect(screen.queryByDisplayValue(notice.shortMessage)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Vista previa del aviso" }));
  expect(screen.getByRole("dialog", { description: notice.message })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(saveNotice).not.toHaveBeenCalled();
  expect(document.cookie).not.toContain("lossabios_promo_");

  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Aviso guardado.");
  expect(saveNotice.mock.calls[0][0]).toEqual({ id: "aviso", ...notice, display: "popup" });

  client.setQueryData(key, [{ ...notice, _id: "aviso", display: "popup" }]);
  await screen.findByText("Ventana emergente");
  fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
  expect(screen.getByRole("radio", { name: "Ventana emergente", checked: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Banner" }));
  expect(screen.getByDisplayValue(notice.shortMessage)).toBeTruthy();
});

it.each(["live update", "rejected save"])("keeps the notice draft until staff reload after a %s", async (source) => {
  const { client } = await open();
  const key = convexQuery(api.notices.list, { from: restaurantNow().date }).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual([]));
  const notice = { ...publicNotice, version: 2 };
  client.setQueryData(key, [notice]);
  await openNotices();
  fireEvent.click(screen.getByRole("button", { name: "Editar" }));
  const message = screen.getByLabelText<HTMLTextAreaElement>("Aviso");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Guardar cambios" });
  fireEvent.change(message, { target: { value: "Mi borrador" } });
  if (source === "rejected save") {
    saveNotice.mockRejectedValueOnce(new ConvexError({ kind: "conflict", message: "El aviso cambió." }));
    fireEvent.click(save);
    await screen.findByText(/El aviso cambió/);
    expect(saveNotice.mock.calls[0][0]).toMatchObject({ id: notice._id, version: 2 });
    expect(save.disabled).toBe(true);
  }
  client.setQueryData(key, [{ ...notice, version: 3, message: "Texto actualizado" }]);
  const reload = await screen.findByRole<HTMLButtonElement>("button", { name: "Cargar última versión" });
  await waitFor(() => expect(reload.disabled).toBe(false));
  expect(save.disabled).toBe(true);
  expect(message.value).toBe("Mi borrador");
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(reload);
  expect(confirm).toHaveBeenCalledOnce();
  expect(message.value).toBe("Mi borrador");
  fireEvent.click(reload);
  expect(message.value).toBe("Texto actualizado");
  expect(save.disabled).toBe(false);
  fireEvent.change(message, { target: { value: "Texto revisado" } });
  fireEvent.click(save);
  await screen.findByText("Aviso guardado.");
  expect(saveNotice.mock.lastCall?.[0]).toMatchObject({ id: notice._id, version: 3, message: "Texto revisado" });
});

it("edits a banner indicator from Avisos, guards its draft and lets staff remove it", async () => {
  const { client } = await open();
  const key = convexQuery(api.notices.list, { from: restaurantNow().date }).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual([]));
  const dates = { startDate: "2026-12-28", endDate: "2027-01-05" };
  const notice = { ...dates, message: "Horario especial de fin de año", display: "banner" };
  const indicator = { ...dates, label: "Fin de año", color: "orange" };
  client.setQueryData(key, [{ _id: "a", ...notice, indicator }]);
  await openNotices();
  const edit = await screen.findByRole("button", { name: "Editar" });
  fireEvent.click(edit);
  expect(screen.getByRole("radio", { name: "Naranja", checked: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Verde" }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(screen.getByRole("link", { name: "Cierres" }));
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  fireEvent.change(screen.getByLabelText("Texto del indicador"), { target: { value: "Nuevo horario" } });
  const end = screen.getByLabelText<HTMLInputElement>(/Mostrar indicador hasta/);
  fireEvent.change(end, { target: { value: "06/01/2027" } });
  expect(end.checkValidity()).toBe(false);
  fireEvent.change(end, { target: { value: "31/12/2026" } });
  expect(end.checkValidity()).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Nuevo horario/ }));
  expect(screen.getByRole("dialog", { description: notice.message })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Aviso guardado.");
  expect(saveNotice.mock.calls[0][0]).toEqual({
    ...notice, id: "a",
    indicator: { ...indicator, label: "Nuevo horario", color: "green", endDate: "2026-12-31" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Editar" }));
  fireEvent.click(screen.getByRole("switch", { name: /Mantener un indicador/, checked: true }));
  expect(screen.queryByLabelText("Texto del indicador")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Aviso guardado.");
  expect(saveNotice.mock.calls[1][0]).toEqual({ ...notice, id: "a", indicator: null });
});

it("uses one navigation item and offers a draft for an unlinked closure despite an overlapping notice", async () => {
  await openClosures(false);
  expect(screen.queryByText(publicNotice.message)).toBeNull();
  expect(screen.getByText("Sin aviso")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Nuevo aviso" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Crear aviso" }));
  expect(await screen.findByLabelText("Aviso")).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Ventana emergente", checked: true })).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>("Texto del indicador").value).toBe("Cerrado por vacaciones");
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  await screen.findByText(publicNotice.message);
  expect(saveNotice).not.toHaveBeenCalled();
  expect(saveClosure).not.toHaveBeenCalled();
});

it("saves the closure first, then presents a private-note-free draft for explicit publication", async () => {
  const { client } = await open();
  const key = convexQuery(api.bookingClosures.list, { from: restaurantNow().date }).queryKey;
  saveClosure.mockImplementation(async () => {
    client.setQueryData(key, vacationDays);
    return { review: [] };
  });
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  fireEvent.click(screen.getByText("28", { selector: "button" }));
  fireEvent.click(screen.getByText("31", { selector: "button" }));
  fireEvent.change(screen.getByLabelText(/Nota interna/), { target: { value: "Solo equipo" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Informar a los clientes/ }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar y preparar aviso" }));
  const message = await screen.findByLabelText<HTMLTextAreaElement>("Aviso");
  const closure = {
    from: "2026-12-28", to: "2026-12-31", reason: "vacation", services: ["lunch", "dinner"],
  };
  expect(saveClosure.mock.calls[0][0]).toEqual({ ...closure, note: "Solo equipo" });
  expect(message.value).toBe("Del lunes 28 de diciembre al jueves 31 de diciembre estamos cerrados por vacaciones.");
  expect(screen.getByRole("radio", { name: "Rojo", checked: true })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Desde el"), { target: { value: "25/12/2026" } });
  expect(screen.getByLabelText<HTMLInputElement>("Mostrar indicador desde").value).toBe("28/12/2026");
  fireEvent.click(screen.getByRole("button", { name: /Cerrado por vacaciones/ }));
  expect(screen.getByRole("dialog", { description: message.value })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  expect(saveNotice).not.toHaveBeenCalled();
  expect(document.cookie).not.toContain("lossabios_promo_");
  fireEvent.click(screen.getByRole("button", { name: "Publicar aviso" }));
  await screen.findByText("Aviso guardado.");
  expect(saveNotice.mock.calls[0][0]).toEqual({
    message: message.value, display: "popup", closure,
    startDate: "2026-12-25", endDate: closure.to,
    indicator: {
      label: "Cerrado por vacaciones", color: "red", startDate: closure.from, endDate: closure.to,
    },
  });
});

it("opens the linked notice instead of drafting a second one and confirms independent removal", async () => {
  await openClosures();
  expect(screen.getByText("Aviso publicado")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Editar aviso" }));
  expect((await screen.findByLabelText<HTMLTextAreaElement>("Aviso")).value).toBe(publicNotice.message);
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.queryByText(/Este aviso no bloquea reservas/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Quitar" }));
  expect(screen.getByRole("dialog").textContent).toContain("se mantienen");
  fireEvent.click(screen.getByRole("button", { name: "Quitar aviso" }));
  await screen.findByText("Aviso quitado.");
  expect(removeNotice.mock.calls[0][0]).toEqual({ id: "vacation" });
  expect(removeClosure).not.toHaveBeenCalled();
});

it("allows December 28 as the start of an ongoing vacation on December 30 and prepares the full notice", async () => {
  const { client } = await open(member, staff, undefined, "2026-12-30T15:00:00Z");
  const from = restaurantNow().date;
  const key = convexQuery(api.bookingClosures.list, { from }).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual([]));
  const days = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]
    .map((date) => ({ ...vacationDays[0], date, _id: date }));
  client.setQueryData(key, days);
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  fireEvent.click(await screen.findByRole("button", { name: "Editar cierre" }));
  fireEvent.click(screen.getByRole("button", { name: "Cambiar fechas" }));
  const start = screen.getByLabelText<HTMLInputElement>("Nueva fecha de inicio");
  fireEvent.change(start, { target: { value: "28/12/2026" } });
  expect(start.checkValidity()).toBe(true);
  const end = screen.getByLabelText<HTMLInputElement>("Nueva fecha de fin");
  expect(end.value).toBe("04/01/2027");
  expect(screen.getByText("Del lunes 28/12 al lunes 04/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  fireEvent.change(end, { target: { value: "05/01/2027" } });
  expect(screen.getByText("Del lunes 28/12 al martes 05/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  fireEvent.change(end, { target: { value: "28/12/2026" } });
  expect(end.checkValidity()).toBe(false);
  fireEvent.change(end, { target: { value: "04/01/2027" } });
  saveClosure.mockImplementationOnce(async () => {
    client.setQueryData(key, [vacationDays[0], ...days]);
    return { review: [] };
  });
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Guardar cambios" }).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Cierre del lunes 28/12 al lunes 04/01");
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2026-12-28", to: "2027-01-04", replace: { from, to: "2027-01-04" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Crear aviso" }));
  const message = await screen.findByLabelText<HTMLTextAreaElement>("Aviso");
  expect(message.value).toBe("Del lunes 28 de diciembre al lunes 4 de enero estamos cerrados por vacaciones.");
  expect(screen.getByLabelText<HTMLInputElement>("Mostrar indicador desde").value).toBe("28/12/2026");
  expect(saveNotice).not.toHaveBeenCalled();
});

it("lets a range begin in the past while keeping past single days and past end dates disabled", async () => {
  const { client } = await open(member, staff, undefined, "2026-12-30T15:00:00Z");
  const key = convexQuery(api.bookingClosures.list, { from: restaurantNow().date }).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual([]));
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  const day = (value: string) => screen.getByText<HTMLButtonElement>(value, { selector: "button" });
  expect(day("28").disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  await waitFor(() => expect(day("28").disabled).toBe(false));
  expect(day("29").disabled).toBe(false);
  fireEvent.click(day("28"));
  expect(day("27").disabled).toBe(true);
  expect(day("29").disabled).toBe(true);
  fireEvent.click(day("31"));
  saveClosure.mockResolvedValueOnce({ review: [] });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cierre" }));
  await screen.findByText("Cierre guardado.");
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2026-12-28", to: "2026-12-31", reason: "vacation",
  });
});

it("lets staff finish a vacation when only its first day and an independent popup were saved", async () => {
  const { client } = await open(member, staff, undefined, "2027-01-01T15:00:00Z");
  const from = restaurantNow().date;
  const notices = convexQuery(api.notices.list, { from }).queryKey;
  await waitFor(() => expect(client.getQueryData(notices)).toEqual([]));
  client.setQueryData(notices, [{ ...publicNotice, startDate: "2026-12-28", endDate: "2027-01-05" }]);
  client.setQueryData(convexQuery(api.bookingClosures.recent, { before: from }).queryKey, [vacationDays[0]]);
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText(/Los avisos del sitio no bloquean reservas/);
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  fireEvent.click(screen.getByRole("button", { name: /28 de diciembre/i }));
  fireEvent.click(screen.getByRole("button", { name: /martes, 5 de enero/i }));
  expect(screen.getByText(/Cierre anterior del lunes 28\/12/)).toBeTruthy();
  expect(screen.getByDisplayValue("Solo equipo")).toBeTruthy();
  expect(screen.queryByText("Aviso vinculado")).toBeNull();
  saveClosure.mockResolvedValueOnce({ review: [] });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Cierre guardado.");
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2026-12-28", to: "2027-01-05", reason: "vacation", services: ["lunch", "dinner"], note: "Solo equipo",
  });
  expect(saveNotice).not.toHaveBeenCalled();
});

it("shows finished closures on demand without counting the past days of an ongoing vacation twice", async () => {
  const { client } = await open(member, staff, undefined, "2026-12-31T15:00:00Z");
  const from = restaurantNow().date;
  const days = convexQuery(api.bookingClosures.list, { from }).queryKey;
  await waitFor(() => expect(client.getQueryData(days)).toEqual([]));
  client.setQueryData(days, vacationDays);
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("lunes 28/12 al jueves 31/12");
  const key = (before: string) => convexQuery(api.bookingClosures.history, { before }).queryKey;
  expect(client.getQueryState(key("2026-12-28"))).toBeUndefined();
  const event = {
    id: "event", from: "2026-12-24", to: "2026-12-25", services: ["dinner"], reason: "private_event", note: "Fin de año",
  };
  client.setQueryDefaults(key("2026-12-28"), {
    queryFn: async () => ({ entries: [event], nextBefore: event.from }),
  });
  client.setQueryDefaults(key(event.from), {
    queryFn: async () => ({
      entries: [{ id: "older", from: "2025-12-20", to: "2025-12-20", services: ["lunch"], reason: "closed" }],
      nextBefore: null,
    }),
  });

  fireEvent.click(screen.getByRole("tab", { name: "Cierres anteriores" }));
  const history = within(await screen.findByRole("tabpanel", { name: "Cierres anteriores" }));
  await history.findByText("jueves 24/12/2026 al viernes 25/12/2026");
  expect(history.getByText("Cena")).toBeTruthy();
  expect(history.getByText("Evento privado")).toBeTruthy();
  expect(history.getByText("Fin de año")).toBeTruthy();
  expect(history.queryByText("Solo equipo")).toBeNull();
  expect(history.queryByText(/aviso/i)).toBeNull();
  expect(client.getQueryState(key(event.from))).toBeUndefined();
  fireEvent.click(history.getByRole("button", { name: "Ver más cierres" }));
  await history.findByText("sábado 20/12/2025");
  expect(history.getAllByRole("listitem")).toHaveLength(2);
  expect(history.getAllByRole("button", { name: "Eliminar" })).toHaveLength(2);
  expect(history.queryByRole("button", { name: "Ver más cierres" })).toBeNull();
  expect(history.queryByRole("button", { name: "Editar cierre" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Próximos cierres" }));
  expect(await screen.findByRole("button", { name: "Editar cierre" })).toBeTruthy();
  await waitFor(() => {
    expect(client.getQueryState(key("2026-12-28"))).toBeUndefined();
    expect(client.getQueryState(key(event.from))).toBeUndefined();
  });
  expect(saveClosure).not.toHaveBeenCalled();
  expect(removeClosure).not.toHaveBeenCalled();
});

it("confirms a complete history entry, moves it to the trash and restores it without changing a notice", async () => {
  const { client } = await open();
  const historyKey = convexQuery(api.bookingClosures.history, { before: "2026-12-25" }).queryKey;
  const trashKey = convexQuery(api.bookingClosures.trash, { cursor: null }).queryKey;
  const item = { id: "first", from: "2026-12-20", to: "2026-12-21", services: ["dinner"], reason: "private_event" };
  const empty = { entries: [], nextBefore: null };
  const deletedAt = Date.now();
  let deleted = false;
  client.setQueryDefaults(historyKey, { queryFn: async () => deleted ? empty : { ...empty, entries: [item] } });
  client.setQueryDefaults(trashKey, {
    queryFn: async () => deleted ? { ...empty, entries: [{ ...item, deletedAt }] } : empty,
  });
  softDeleteClosure.mockImplementationOnce(async () => {
    deleted = true;
    client.setQueryData(historyKey, empty);
  });
  restoreClosure.mockImplementationOnce(async () => {
    deleted = false;
    client.setQueryData(trashKey, empty);
  });

  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  fireEvent.click(screen.getByRole("tab", { name: "Cierres anteriores" }));
  const dates = "domingo 20/12/2026 al lunes 21/12/2026";
  const remove = await screen.findByRole("button", { name: "Eliminar", description: dates });
  const viewTrash = screen.getByRole("button", { name: "Ver papelera" });
  expect(viewTrash.classList.contains("underline")).toBe(true);
  expect(viewTrash.querySelector(".lucide-arrow-right")).toBeTruthy();
  expect(viewTrash.querySelector(".lucide-trash")).toBeNull();
  expect(remove.querySelector(".lucide-trash")).toBeTruthy();
  expect(remove.getAttribute("aria-haspopup")).toBe("dialog");
  expect(client.getQueryState(trashKey)).toBeUndefined();
  fireEvent.click(remove);
  const dialog = await screen.findByRole("dialog", { name: "¿Eliminar este cierre?" });
  expect(dialog.textContent).toContain(dates);
  expect(dialog.textContent).toContain("Podés restaurarlo");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  expect(softDeleteClosure).not.toHaveBeenCalled();
  fireEvent.click(remove);
  fireEvent.click(await screen.findByRole("button", { name: "Mover a la papelera" }));
  await screen.findByText("Cierre enviado a la papelera.");
  expect(softDeleteClosure.mock.calls[0][0]).toEqual({ id: item.id, from: item.from, to: item.to });
  await screen.findByText("No hay cierres anteriores.");
  fireEvent.click(screen.getByRole("button", { name: "Ver papelera" }));
  expect(screen.getByRole("heading", { name: "Cierres eliminados" })).toBeTruthy();
  expect(softDeleteClosure).toHaveBeenCalledOnce();
  expect(restoreClosure).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Restaurar", description: dates }));
  await screen.findByText("La papelera está vacía.");
  expect(restoreClosure.mock.calls[0][0]).toEqual({ id: item.id, deletedAt });
  fireEvent.click(screen.getByRole("button", { name: "Volver al historial" }));
  await screen.findByText(dates);
  expect(removeClosure).not.toHaveBeenCalled();
  expect(removeNotice).not.toHaveBeenCalled();
});

it("keeps the confirmation open on a stale history entry and clears the error on cancel", async () => {
  const { client } = await open();
  const key = convexQuery(api.bookingClosures.history, { before: "2026-12-25" }).queryKey;
  const item = { id: "first", from: "2026-12-20", to: "2026-12-20", services: ["lunch"], reason: "closed" };
  client.setQueryDefaults(key, { queryFn: async () => ({ entries: [item], nextBefore: null }) });
  softDeleteClosure.mockRejectedValueOnce(new ConvexError("El cierre cambió."));
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  fireEvent.click(await screen.findByRole("tab", { name: "Cierres anteriores" }));
  fireEvent.click(await screen.findByRole("button", { name: "Eliminar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mover a la papelera" }));
  expect((await screen.findByRole("alert")).textContent).toBe("El cierre cambió.");
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("Cierre enviado a la papelera.")).toBeNull();
});

it("lets staff check history even when no closures are scheduled, using the restaurant's day", async () => {
  const { queryFn } = await open();
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  fireEvent.click(screen.getByRole("tab", { name: "Cierres anteriores" }));
  await screen.findByText("No hay cierres anteriores.");
  expect(queryFn.mock.calls.map(([{ queryKey }]) => queryKey.slice(1))).toContainEqual(
    ["bookingClosures:history", { before: "2026-12-25" }],
  );
});

it("retries history without discarding an unsaved closure", async () => {
  const { queryFn } = await open();
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  fireEvent.click(screen.getByRole("button", { name: /28 de diciembre/i }));
  fireEvent.change(screen.getByLabelText(/Nota interna/), { target: { value: "Borrador" } });
  queryFn.mockRejectedValueOnce(new Error("Offline"));
  fireEvent.click(screen.getByRole("tab", { name: "Cierres anteriores" }));
  await screen.findByText("No se pudieron cargar los cierres anteriores.");
  fireEvent.click(screen.getByRole("button", { name: "Volver a intentar" }));
  await screen.findByText("No hay cierres anteriores.");
  expect(screen.getByDisplayValue("Borrador")).toBeTruthy();
  expect(screen.getByText("Cambios sin guardar.")).toBeTruthy();
  expect(saveClosure).not.toHaveBeenCalled();
});

it("keeps a matching past start out of upcoming closures and reviews the entire extended vacation", async () => {
  const { client } = await open(member, staff, undefined, "2026-12-31T15:00:00Z");
  const from = restaurantNow().date;
  const daysKey = convexQuery(api.bookingClosures.list, { from }).queryKey;
  const noticesKey = convexQuery(api.notices.list, { from }).queryKey;
  const recentKey = convexQuery(api.bookingClosures.recent, { before: from }).queryKey;
  await waitFor(() => expect(client.getQueryData(noticesKey)).toEqual([]));
  const notice = { ...publicNotice, startDate: from, endDate: "2027-01-05" };
  const rest = [from, "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"]
    .map((date) => ({ ...vacationDays[0], date, _id: date, noticeId: notice._id }));
  client.setQueryData(daysKey, rest);
  client.setQueryData(noticesKey, [notice]);
  client.setQueryData(recentKey, [vacationDays[0]]);
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("jueves 31/12 al martes 05/01");
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  expect(screen.getAllByRole("button", { name: "Editar cierre" })).toHaveLength(1);
  fireEvent.click(screen.getByText("28", { selector: "button" }));
  fireEvent.click(screen.getByText("31", { selector: "button" }));
  expect(screen.getByDisplayValue("Solo equipo")).toBeTruthy();
  expect(screen.getByText("Aviso vinculado")).toBeTruthy();
  expect(screen.getByText("Del lunes 28/12 al martes 05/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Quitar cierre/ })).toBeNull();
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Guardar cambios" });
  fireEvent.click(screen.getByRole("radio", { name: "Cena" }));
  expect(save.disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("lunes 28/12");
  fireEvent.click(screen.getByRole("radio", { name: "Todo el día" }));
  saveClosure.mockImplementationOnce(async () => {
    const previous = vacationDays.slice(0, 2).map((day) => ({ ...day, noticeId: notice._id }));
    client.setQueryData(daysKey, [...previous, ...rest]);
    client.setQueryData(noticesKey, [{ ...notice, closureChangedAt: 100, closureRevision: 1 }]);
    return { review: [notice._id] };
  });
  fireEvent.click(save);
  fireEvent.click(await screen.findByRole("button", { name: "Revisar aviso" }));
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2026-12-28", to: from, reason: "vacation", services: ["lunch", "dinner"], note: "Solo equipo",
  });
  fireEvent.click(await screen.findByRole("button", { name: /Usar texto/ }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Aviso").value)
    .toBe("Del lunes 28 de diciembre al martes 5 de enero estamos cerrados por vacaciones.");
  expect(screen.getByLabelText<HTMLInputElement>("Mostrar indicador desde").value).toBe("28/12/2026");
  expect(screen.getByLabelText<HTMLInputElement>("Mostrar indicador hasta (incluido)").value).toBe("05/01/2027");
  expect(saveNotice).not.toHaveBeenCalled();
});

async function openJanuaryVacation() {
  const { client } = await open(member, staff, undefined, "2027-01-01T15:00:00Z");
  const from = restaurantNow().date;
  const days = convexQuery(api.bookingClosures.list, { from }).queryKey;
  const notices = convexQuery(api.notices.list, { from }).queryKey;
  await waitFor(() => expect(client.getQueryData(notices)).toEqual([]));
  client.setQueryData(days, [11, 13, 14, 15, 16, 17, 18, 19].map((day) => ({
    ...vacationDays[0], _id: String(day), date: `2027-01-${day}`, noticeId: publicNotice._id,
  })));
  client.setQueryData(notices, [{ ...publicNotice, endDate: "2027-01-19" }]);
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByRole("button", { name: "Editar cierre" });
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  const day = (number: string) => screen.getByText(number, { selector: "button" });
  fireEvent.click(day("13"));
  return day;
}

it("explains when January 13–15 is part of a saved vacation and lets staff edit the whole closure", async () => {
  const day = await openJanuaryVacation();
  fireEvent.click(day("15"));

  expect(day("14").getAttribute("data-range-middle")).toBe("true");
  expect(screen.getByText("El cierre completo va del lunes 11/01 al martes 19/01.")).toBeTruthy();
  expect(screen.getByText("Estás editando solo del miércoles 13/01 al viernes 15/01.")).toBeTruthy();
  expect(screen.queryByText("Mover selección")).toBeNull();
  expect(screen.getByText("Del lunes 11/01 al martes 19/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  const save = screen.getByRole<HTMLButtonElement>("button", {
    name: "Guardar cambios", description: "No hay cambios para guardar.",
  });
  expect(save.disabled).toBe(true);
  const note = screen.getByLabelText(/Nota interna/);
  fireEvent.change(note, { target: { value: "Horario especial" } });
  expect(save.disabled).toBe(false);
  expect(screen.getByText("Del miércoles 13/01 al viernes 15/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  expect(screen.queryByText("No hay cambios para guardar.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Editar cierre completo" }));
  fireEvent.click(await screen.findByRole("button", { name: "Seguir editando" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByDisplayValue("Horario especial")).toBeTruthy();
  fireEvent.change(note, { target: { value: vacationDays[0].note } });
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Editar cierre completo" }));
  expect(screen.getByText("Cierre del lunes 11/01 al martes 19/01")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Editar cierre completo" })).toBeNull();
  expect(day("11").getAttribute("data-range-start")).toBe("true");
  expect(day("19").getAttribute("data-range-end")).toBe("true");
  expect(screen.getByRole("button", { name: "Cambiar fechas" })).toBeTruthy();
  expect(saveClosure).not.toHaveBeenCalled();
  expect(removeClosure).not.toHaveBeenCalled();
});

it("explains which days return to regular hours before replacing January 13–14", async () => {
  const day = await openJanuaryVacation();
  fireEvent.click(day("14"));
  const changeDates = () => screen.getByRole("button", { name: "Cambiar estas fechas por otras" });
  const note = screen.getByLabelText(/Nota interna/);
  expect(note.compareDocumentPosition(changeDates()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByLabelText("Nueva fecha de inicio")).toBeNull();
  fireEvent.change(note, { target: { value: "Borrador" } });
  fireEvent.click(changeDates());
  expect(screen.getByText("El resto del cierre no cambia.")).toBeTruthy();
  const changeStart = (value: string) => fireEvent.change(screen.getByLabelText("Nueva fecha de inicio"), { target: { value } });
  const changeEnd = (value: string) => fireEvent.change(screen.getByLabelText("Nueva fecha de fin"), { target: { value } });
  changeStart("14/01/2027");
  expect(screen.getByText("Volverá a regir el horario habitual el miércoles 13/01.")).toBeTruthy();
  changeEnd("15/01/2027");
  expect(screen.getByRole<HTMLButtonElement>("button", {
    name: "Guardar cambios", description: "El viernes 15/01 ya tiene un cierre. Elegí otras fechas.",
  }).disabled).toBe(true);
  expect(screen.queryByText(/El cierre se aplicará/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancelar cambio de fechas" }));
  expect(screen.getByDisplayValue("Borrador")).toBeTruthy();
  expect(screen.queryByLabelText("Nueva fecha de inicio")).toBeNull();
  expect(saveClosure).not.toHaveBeenCalled();

  fireEvent.click(changeDates());
  changeStart("22/01/2027");
  changeEnd("23/01/2027");
  expect(screen.getByText("El cierre se aplicará del viernes 22/01 al sábado 23/01.")).toBeTruthy();
  expect(screen.getByText("Volverá a regir el horario habitual del miércoles 13/01 al jueves 14/01.")).toBeTruthy();
  saveClosure.mockResolvedValueOnce({ review: [] });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Cierre guardado.");
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2027-01-22", to: "2027-01-23", note: "Borrador",
    replace: { from: "2027-01-13", to: "2027-01-14", noticeId: publicNotice._id },
  });
  expect(removeClosure).not.toHaveBeenCalled();
});

it("keeps a single-day edit inside a longer closure scoped to the chosen day", async () => {
  await openClosures();
  fireEvent.click(screen.getByRole("button", { name: /miércoles, 30 de diciembre/i }));
  expect(screen.getByText("Estás editando solo el miércoles 30/12.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Cambiar esta fecha por otra" })).toBeTruthy();
  expect(screen.getByText("No hay cambios para guardar.")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Cena" }));
  saveClosure.mockResolvedValueOnce({ review: [] });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Cierre guardado.");
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2026-12-30", to: "2026-12-30", services: ["dinner"],
  });
});

it("shows January 11 through 19 in the Reservas preview before the closure is saved", async () => {
  await open(member, staff, undefined, "2027-01-01T15:00:00Z");
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  fireEvent.click(screen.getByRole("button", { name: /lunes, 11 de enero/i }));
  fireEvent.click(screen.getByRole("button", { name: /martes, 19 de enero/i }));
  expect(screen.getByText("Del lunes 11/01 al martes 19/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  expect(screen.queryByText("No hay cambios para guardar.")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Guardar cierre" }).disabled).toBe(false);
  expect(saveClosure).not.toHaveBeenCalled();
  expect(saveNotice).not.toHaveBeenCalled();
});

it("keeps the note and notice when picking an implicit Tuesday inside a vacation", async () => {
  await openClosures();
  const day = (value: string) => screen.getByRole("button", { name: new RegExp(`, ${value} de diciembre`, "i") });
  fireEvent.click(day("29"));
  expect(screen.getByText("Estás editando solo el martes 29/12.")).toBeTruthy();
  expect(screen.getByDisplayValue("Solo equipo")).toBeTruthy();
  expect(screen.getByText("Aviso vinculado")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  fireEvent.click(day("30"));
  expect(screen.getByText("Estás editando solo del martes 29/12 al miércoles 30/12.")).toBeTruthy();
  fireEvent.click(day("28"));
  fireEvent.click(day("29"));
  expect(screen.getByText("Estás editando solo del lunes 28/12 al martes 29/12.")).toBeTruthy();
  expect(screen.getByDisplayValue("Solo equipo")).toBeTruthy();
  expect(screen.getByText("No hay cambios para guardar.")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Cena" }));
  saveClosure.mockResolvedValueOnce({ review: [] });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Cierre guardado.");
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2026-12-28", to: "2026-12-29", services: ["dinner"], note: "Solo equipo",
  });
});

it("offers to extend a Monday closure through Tuesday without clearing its note", async () => {
  const { client, daysKey } = await openClosures();
  client.setQueryData(daysKey, [{ ...vacationDays[0], noticeId: publicNotice._id }]);
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  fireEvent.click(screen.getByText("28", { selector: "button" }));
  fireEvent.click(screen.getByText("29", { selector: "button" }));
  expect(screen.getByDisplayValue("Solo equipo")).toBeTruthy();
  expect(screen.getByText("Aviso vinculado")).toBeTruthy();
  saveClosure.mockResolvedValueOnce({ review: [] });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Cierre guardado.");
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    from: "2026-12-28", to: "2026-12-29", reason: "vacation", note: "Solo equipo",
  });
});

it("allows a single Tuesday and includes it in the preview when a range starts on Tuesday", async () => {
  await open();
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  fireEvent.click(screen.getByText("29", { selector: "button" }));
  expect(screen.getByText("Cerrar el martes 29/12")).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Todo el día", checked: true })).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Cerrado", checked: true })).toBeTruthy();
  expect(screen.queryByText("Mensaje al elegir la fecha en Reservas")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  fireEvent.click(screen.getByText("31", { selector: "button" }));
  expect(screen.getByText("Cerrar del martes 29/12 al jueves 31/12")).toBeTruthy();
  expect(screen.getByText("Del martes 29/12 al jueves 31/12 el restaurante está cerrado por vacaciones.")).toBeTruthy();
});

it("selects Tuesday January 5 as the inclusive vacation end for the notice and indicator", async () => {
  const { client } = await open(member, staff, undefined, "2027-01-01T15:00:00Z");
  const key = convexQuery(api.bookingClosures.list, { from: restaurantNow().date }).queryKey;
  await waitFor(() => expect(client.getQueryData(key)).toEqual([]));
  fireEvent.click(screen.getByRole("link", { name: "Cierres y avisos" }));
  await screen.findByText("No hay cierres programados.");
  fireEvent.click(screen.getByRole("button", { name: "Varios días" }));
  const start = () => screen.getByRole<HTMLButtonElement>("button", { name: /28 de diciembre/i });
  await waitFor(() => expect(start().disabled).toBe(false));
  fireEvent.click(start());
  const end = screen.getByRole<HTMLButtonElement>("button", { name: /martes, 5 de enero/i });
  expect(end.disabled).toBe(false);
  fireEvent.click(end);
  expect(screen.getByText("Cerrar del lunes 28/12 al martes 05/01")).toBeTruthy();
  expect(screen.getByText(/Abarca 9 días/)).toBeTruthy();
  saveClosure.mockImplementationOnce(async () => {
    const dates = ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"];
    client.setQueryData(key, [...vacationDays, ...dates.map((date) => ({ ...vacationDays[0], date, _id: date }))]);
    return { review: [] };
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /Informar a los clientes/ }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar y preparar aviso" }));
  const message = await screen.findByLabelText<HTMLTextAreaElement>("Aviso");
  expect(message.value).toBe("Del lunes 28 de diciembre al martes 5 de enero estamos cerrados por vacaciones.");
  expect(screen.getByLabelText<HTMLInputElement>("Hasta el (incluido)").value).toBe("05/01/2027");
  expect(screen.getByLabelText<HTMLInputElement>("Mostrar indicador hasta (incluido)").value).toBe("05/01/2027");
  expect(saveNotice).not.toHaveBeenCalled();
});

it("moves a closure and offers a reviewed update without replacing custom text automatically", async () => {
  const { client, daysKey, noticesKey } = await openClosures();
  fireEvent.click(screen.getByRole("button", { name: "Editar cierre" }));
  fireEvent.click(screen.getByRole("button", { name: "Cambiar fechas" }));
  fireEvent.change(screen.getByLabelText("Nueva fecha de fin"), { target: { value: "30/12/2026" } });
  saveClosure.mockImplementation(async () => {
    client.setQueryData(daysKey, vacationDays.slice(0, 2).map((d) => ({ ...d, noticeId: publicNotice._id })));
    client.setQueryData(noticesKey, [{ ...publicNotice, closureChangedAt: 100, closureRevision: 1 }]);
    return { review: [publicNotice._id] };
  });
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  fireEvent.click(await screen.findByRole("button", { name: "Revisar aviso" }));
  expect(saveClosure.mock.calls[0][0]).toMatchObject({
    to: "2026-12-30", replace: { from: "2026-12-28", to: "2026-12-31", noticeId: "vacation" },
  });
  const message = await screen.findByLabelText<HTMLTextAreaElement>("Aviso");
  expect(message.value).toBe(publicNotice.message);
  expect(screen.getByRole("switch", { name: /Mantener un indicador/, checked: false })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Usar texto/ }));
  expect(screen.getByRole("switch", { name: /Mantener un indicador/, checked: true })).toBeTruthy();
  expect(message.value).toContain("miércoles 30 de diciembre");
  expect(screen.getByLabelText<HTMLInputElement>("Desde el").value).toBe("25/12/2026");
  expect(screen.getByLabelText<HTMLInputElement>("Hasta el (incluido)").value).toBe("30/12/2026");
  expect(saveNotice).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
  await screen.findByText("Aviso guardado.");
  expect(saveNotice.mock.calls[0][0]).toMatchObject({
    id: "vacation", reviewedChange: 100, closureRevision: 1,
    indicator: {
      label: "Cerrado por vacaciones", color: "red", startDate: "2026-12-28", endDate: "2026-12-30",
    },
  });
});

it.each([
  { change: "only the closure revision changes", closureRevision: 1, closureChangedAt: 200 },
  { change: "only the review status changes", closureRevision: 2, closureChangedAt: undefined },
  {
    change: "the closure moves from December to January during a save",
    closureRevision: 1, closureChangedAt: undefined,
    movedDates: ["2027-01-02", "2027-01-03"],
    suggestion: "Del sábado 2 de enero al domingo 3 de enero estamos cerrados por vacaciones.",
  },
])("preserves the draft and reloads a linked notice when $change", async (before) => {
  const { client, daysKey, noticesKey } = await openClosures();
  const notice = { ...publicNotice, version: 3 };
  client.setQueryData(noticesKey, [{
    ...notice, closureRevision: before.closureRevision, closureChangedAt: before.closureChangedAt,
  }]);
  fireEvent.click(screen.getByRole("link", { name: "Avisos" }));
  fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
  const message = screen.getByLabelText<HTMLTextAreaElement>("Aviso");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Guardar cambios" });
  fireEvent.change(message, { target: { value: "Nuevo texto" } });
  if (before.movedDates) {
    saveNotice.mockRejectedValueOnce(new ConvexError({ kind: "conflict", message: "El cierre cambió." }));
    fireEvent.click(save);
    const waiting = await screen.findByRole<HTMLButtonElement>("button", { name: "Cargar última versión" });
    expect(waiting.disabled).toBe(true);
    expect(saveNotice.mock.calls[0][0]).toMatchObject({ id: notice._id, version: 3, closureRevision: 1 });
    client.setQueryData(daysKey, before.movedDates.map((date) => ({
      ...vacationDays[0], _id: date, date, noticeId: notice._id,
    })));
  }
  client.setQueryData(noticesKey, [{ ...notice, closureRevision: 2, closureChangedAt: 200 }]);
  const reload = await screen.findByRole<HTMLButtonElement>("button", { name: "Cargar última versión" });
  await waitFor(() => expect(reload.disabled).toBe(false));
  expect(screen.getByRole("alert").textContent).toContain("El cierre cambió");
  expect(save.disabled).toBe(true);
  expect(message.value).toBe("Nuevo texto");
  expect(screen.queryByRole("button", { name: /Usar texto/ })).toBeNull();
  expect(saveNotice).toHaveBeenCalledTimes(before.movedDates ? 1 : 0);
  vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(reload);
  expect(message.value).toBe("Nuevo texto");
  fireEvent.click(reload);
  expect(message.value).toBe(notice.message);
  const apply = screen.getByRole("button", { name: /Usar texto/ });
  if (before.movedDates) {
    expect(screen.getByText(before.suggestion)).toBeTruthy();
    fireEvent.click(apply);
    expect(message.value).toBe(before.suggestion);
    expect(screen.getByLabelText<HTMLInputElement>("Desde el").value).toBe("25/12/2026");
    expect(screen.getByLabelText<HTMLInputElement>("Hasta el (incluido)").value).toBe("03/01/2027");
    expect(screen.getByLabelText<HTMLInputElement>("Mostrar indicador desde").value).toBe("02/01/2027");
    expect(screen.getByLabelText<HTMLInputElement>("Mostrar indicador hasta (incluido)").value).toBe("03/01/2027");
  }
  expect(save.disabled).toBe(false);
  fireEvent.click(save);
  await screen.findByText("Aviso guardado.");
  expect(saveNotice.mock.lastCall?.[0]).toMatchObject({
    id: "vacation", version: 3, closureRevision: 2, reviewedChange: 200,
  });
  if (before.movedDates) {
    expect(saveNotice.mock.lastCall?.[0]).toMatchObject({
      message: before.suggestion, startDate: "2026-12-25", endDate: "2027-01-03",
      indicator: { startDate: "2027-01-02", endDate: "2027-01-03" },
    });
  }
});

it.each([["Quitar solo el cierre", "keep"], ["Quitar cierre y aviso", "remove"]])(
  "asks about the linked notice before %s", async (label, action) => {
    await openClosures();
    fireEvent.click(screen.getByRole("button", { name: "Editar cierre" }));
    fireEvent.click(screen.getByRole("button", { name: "Quitar cierres" }));
    expect(removeClosure).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(removeClosure).toHaveBeenCalledOnce());
    expect(removeClosure.mock.calls[0][0]).toEqual({
      from: "2026-12-28", to: "2026-12-31", notices: { ids: ["vacation"], action },
    });
  },
);

it("guards closure changes when switching tabs and lets staff keep working", async () => {
  await openClosures();
  fireEvent.click(screen.getByRole("button", { name: "Editar cierre" }));
  fireEvent.change(screen.getByLabelText(/Nota interna/), { target: { value: "Borrador" } });
  fireEvent.click(screen.getByRole("link", { name: "Avisos" }));
  expect((await screen.findByRole("dialog")).textContent).toContain("cierre");
  fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByDisplayValue("Borrador")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Avisos" }));
  fireEvent.click(await screen.findByRole("button", { name: "Descartar cambios" }));
  await screen.findByText("Avisos en el sitio");
  expect(saveClosure).not.toHaveBeenCalled();
});

it("guards an independent draft on tab changes and stops asking after a revert", async () => {
  await open();
  await openNotices();
  fireEvent.click(screen.getByRole("button", { name: "Nuevo aviso" }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const message = screen.getByLabelText("Aviso");
  fireEvent.change(message, { target: { value: "Borrador" } });
  fireEvent.click(screen.getByRole("link", { name: "Cierres" }));
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  expect(screen.getByDisplayValue("Borrador")).toBeTruthy();
  fireEvent.change(message, { target: { value: "" } });
  fireEvent.click(screen.getByRole("link", { name: "Cierres" }));
  await screen.findByText("No hay cierres programados.");
  expect(confirm).toHaveBeenCalledOnce();
});

it("rolls default notice dates forward at midnight without replacing typed values", async () => {
  const intervals = vi.spyOn(globalThis, "setInterval");
  await open();
  await openNotices();
  fireEvent.click(await screen.findByRole("button", { name: "Nuevo aviso" }));
  const start = screen.getByLabelText<HTMLInputElement>("Desde el");
  const end = screen.getByLabelText<HTMLInputElement>("Hasta el (incluido)");
  fireEvent.change(screen.getByLabelText("Aviso"), { target: { value: "Abrimos tarde" } });
  fireEvent.change(end, { target: { value: "30/12/2026" } });
  fireEvent.blur(end);
  expect(start.value).toBe("25/12/2026");
  vi.setSystemTime(new Date("2026-12-26T03:00:15Z"));
  await act(async () => {
    for (const [tick, ms] of intervals.mock.calls) if (ms === 60_000 && typeof tick === "function") tick();
  });
  expect(start.value).toBe("26/12/2026");
  expect(end.value).toBe("30/12/2026");
  expect(screen.getByDisplayValue("Abrimos tarde")).toBeTruthy();
});

it("doesn't start a second guard on touch before Convex connects", async () => {
  const { preload } = await open(member, { ...staff, isLoading: true, isAuthenticated: false });
  for (const name of ["Por día", "Próximas"]) {
    fireEvent.touchStart(screen.getByRole("link", { name }));
  }
  expect(preload).not.toHaveBeenCalled();
  expect(getAuthState).toHaveBeenCalledTimes(1);
});

it("checks the server again on invalidation and respects a denial", async () => {
  const { router, queryFn } = await open();
  await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(6));
  getAuthState.mockResolvedValue({ ...staff, hasAccess: false });
  await act(async () => {
    await router.invalidate();
  });
  expect(await screen.findByText("Sin acceso")).toBeTruthy();
  expect(getAuthState).toHaveBeenCalledTimes(2);
});

it.each([
  ["failed", "No le llegó", { status: "cancelled" }],
  ["not_configured", "Sin enviar", { paymentStatus: "refunded" }],
] as const)("keeps the %s WhatsApp status visible but only confirms a live paid order", async (status, label, change) => {
  const order = {
    _id: "order", _creationTime: 1, name: "Luz", number: 1, phone: "5491112345678",
    pickup: { date: "2026-12-25", time: "15:00" }, lines: [], total: 123,
    paymentMethod: "mercadopago", paymentStatus: "paid", status: "active", whatsapp: { status },
  };
  const { client, setSession } = await open(member, connecting, {
    path: "/admin/navidad", initialPage: { kind: "orders", data: [order] },
  });
  const link = () => screen.queryByRole("link", { name: "Escribirle por WhatsApp" });
  expect(screen.getByText(label)).toBeTruthy();
  expect(link()).toBeNull();
  const key = convexQuery(api.christmasOrders.list, {}).queryKey;
  client.setQueryData(key, [{ ...order, ...change }]);
  setSession(staff);
  expect(screen.getByText(label)).toBeTruthy();
  expect(link()).toBeNull();
  client.setQueryData(key, [order]);
  await waitFor(() => expect(link()).toBeTruthy());
  client.setQueryData(key, [{ ...order, pickedUpAt: Date.now() }]);
  await waitFor(() => expect(link()).toBeNull());
});
