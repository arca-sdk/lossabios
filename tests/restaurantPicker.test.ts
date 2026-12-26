// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RestaurantSwitcher } from "@/components/restaurant-switcher";
import { Route } from "@/routes/admin.business";

const { getAuthState, listRestaurants, setActive, createOrganization, useUser } = vi.hoisted(
  () => ({
    getAuthState: vi.fn(),
    listRestaurants: vi.fn(),
    setActive: vi.fn(),
    createOrganization: vi.fn(),
    useUser: vi.fn(),
  }),
);
vi.mock("#/server/functions", () => ({ getAuthState, listRestaurants }));
vi.mock("@clerk/tanstack-react-start", () => ({
  useUser,
  useOrganizationList: () => ({ isLoaded: true, setActive, createOrganization }),
  SignOutButton: ({ children }: { children: React.ReactNode }) => children,
}));

const first = { id: "org_1", name: "Centro" };
const second = { id: "org_2", name: "Norte" };

async function openPicker(
  orgId: string | null,
  restaurants: (typeof first)[],
  createOrganizationEnabled = false,
) {
  useUser.mockReturnValue({ user: { createOrganizationEnabled } });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  getAuthState.mockResolvedValue({ userId: "user_1", orgId, hasAccess: !!orgId });
  listRestaurants.mockResolvedValue({ restaurants, incomplete: false });
  // Pause during activation, before the full document navigation.
  setActive.mockImplementation(() => new Promise(() => {}));
  const root = createRootRoute();
  Object.assign(Route.options, { getParentRoute: () => root, path: "/admin/business" });
  const router = createRouter({
    routeTree: root.addChildren([Route]),
    history: createMemoryHistory({ initialEntries: ["/admin/business"] }),
  });
  await router.load();
  render(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(RouterProvider, { router }),
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("allows switching with an active organization and retries a failed switch", async () => {
  await openPicker(first.id, [first, second]);
  expect(await screen.findByRole("button", { name: /Centro/, current: true })).toBeTruthy();
  expect(setActive).not.toHaveBeenCalled();
  setActive.mockRejectedValueOnce(new Error("Offline"));
  fireEvent.click(screen.getByRole("button", { name: "Norte" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Norte" }));
  expect(setActive).toHaveBeenCalledTimes(2);
  expect(setActive).toHaveBeenLastCalledWith({ organization: second.id });
});

it("auto-enters a sole membership on sign-in", async () => {
  await openPicker(null, [second]);
  await waitFor(() => expect(setActive).toHaveBeenCalledWith({ organization: second.id }));
  expect(setActive).toHaveBeenCalledTimes(1);
});

it("lets a waiting user choose when two teams add them", async () => {
  await openPicker(null, []);
  listRestaurants.mockResolvedValue({ restaurants: [first, second], incomplete: false });
  fireEvent.click(await screen.findByRole("button", { name: "Ya me agregaron" }));
  expect(await screen.findByRole("button", { name: "Norte" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Centro" })).toBeTruthy();
  expect(setActive).not.toHaveBeenCalled();
});

it("lets a new owner create and activate a restaurant when Clerk allows it", async () => {
  createOrganization.mockResolvedValue(second);
  await openPicker(null, [], true);
  fireEvent.click(await screen.findByRole("button", { name: "Crear organización" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByText(/organización independiente/)).toBeTruthy();
  expect(createOrganization).not.toHaveBeenCalled();
  fireEvent.change(dialog.getByLabelText("Nombre de la organización"), {
    target: { value: " Norte " },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Crear organización" }));
  await waitFor(() => expect(setActive).toHaveBeenCalledWith({ organization: second.id }));
  expect(createOrganization).toHaveBeenCalledWith({ name: "Norte" });
});

it("keeps the join flow when organization creation is disabled", async () => {
  await openPicker(null, []);
  expect(await screen.findByText("Todavía no estás en el equipo")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Crear organización" })).toBeNull();
});

function renderSwitcher(canCreate = true) {
  useUser.mockReturnValue({ user: { createOrganizationEnabled: canCreate } });
  listRestaurants.mockResolvedValue({ restaurants: [first, second], incomplete: false });
  render(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(RestaurantSwitcher, {
        userId: "user_1",
        orgId: first.id,
        name: first.name,
      }),
    }),
  );
  expect(listRestaurants).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Cambiar de restaurante/ }));
}

it("searches in place and keeps the active restaurant when the current row is selected", async () => {
  renderSwitcher(false);
  const search = await screen.findByRole("searchbox");
  expect(screen.queryByRole("button", { name: "Crear organización" })).toBeNull();
  fireEvent.change(search, { target: { value: "nOR" } });
  expect(screen.getByRole("button", { name: "Norte" })).toBeTruthy();
  expect(screen.queryByRole("button", { current: true })).toBeNull();
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Centro", current: true }));
  await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
  expect(setActive).not.toHaveBeenCalled();
});

it.each([false, true])("reuses only a complete directory on a quick reopen (partial %s)", async (incomplete) => {
  listRestaurants.mockResolvedValueOnce({ restaurants: [first, second], incomplete });
  renderSwitcher(false);
  await screen.findByRole("searchbox");
  fireEvent.click(screen.getByRole("button", { name: "Centro", current: true }));
  await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: /Cambiar de restaurante/ }));
  await screen.findByRole("searchbox");
  await waitFor(() => expect(listRestaurants).toHaveBeenCalledTimes(incomplete ? 2 : 1));
});

it("allows cancelling organization creation without changing the current restaurant", async () => {
  renderSwitcher();
  await screen.findByRole("searchbox");
  const create = screen.getByRole("button", { name: "Crear organización" });
  expect(document.activeElement).not.toBe(create);
  fireEvent.click(create);
  expect(await screen.findByLabelText("Nombre de la organización")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByLabelText("Nombre de la organización")).toBeNull());
  expect(createOrganization).not.toHaveBeenCalled();
  expect(setActive).not.toHaveBeenCalled();
});

async function selectFromHeader() {
  // jsdom supports hash navigation, so start at the handoff path.
  window.history.replaceState(null, "", "/admin/business");
  renderSwitcher();
  fireEvent.click(await screen.findByRole("button", { name: "Norte" }));
}

async function expectSuccessfulHandoff(id: string, destination: string) {
  await waitFor(() => expect(window.location.hash).toBe("#switch"));
  expect(setActive).not.toHaveBeenCalled();
  cleanup();
  // Preserve the handoff hash and capture the final full-page navigation.
  const replace = vi.fn();
  vi.stubGlobal("location", { ...window.location, replace });
  setActive.mockResolvedValueOnce(undefined);
  await openPicker(first.id, [first, second]);
  await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith(destination));
  expect(setActive).toHaveBeenCalledExactlyOnceWith({ organization: id });
  expect(sessionStorage.getItem("switch:user_1:org_1")).toBeNull();
}

it("opens the admin panel after switching to an existing restaurant", async () => {
  await selectFromHeader();
  await expectSuccessfulHandoff(second.id, "/admin");
});

it("opens site setup after creating an organization from the header", async () => {
  window.history.replaceState(null, "", "/admin/business");
  createOrganization.mockResolvedValue({ id: "org_3", name: "Sur" });
  renderSwitcher();
  await screen.findByRole("searchbox");
  fireEvent.click(screen.getByRole("button", { name: "Crear organización" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Crear organización" }));
  fireEvent.change(dialog.getByLabelText("Nombre de la organización"), {
    target: { value: "Sur" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Crear organización" }));
  await expectSuccessfulHandoff("org_3", "/admin/restaurant");
  expect(createOrganization).toHaveBeenCalledExactlyOnceWith({ name: "Sur" });
});

it("activates the header selection once in the fresh document and falls back on failure", async () => {
  await selectFromHeader();
  expect(setActive).not.toHaveBeenCalled();
  cleanup();
  setActive.mockRejectedValueOnce(new Error("Offline"));
  await openPicker(first.id, [first, second]);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(setActive).toHaveBeenCalledExactlyOnceWith({ organization: second.id });
  expect(sessionStorage.getItem("switch:user_1:org_1")).toBeNull();
  expect(screen.getByRole("button", { name: "Norte" })).toBeTruthy();
});
