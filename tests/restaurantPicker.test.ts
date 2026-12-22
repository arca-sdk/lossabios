// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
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
  fireEvent.change(await screen.findByLabelText("Nombre del nuevo restaurante"), {
    target: { value: " Norte " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Crear restaurante" }));
  await waitFor(() => expect(setActive).toHaveBeenCalledWith({ organization: second.id }));
  expect(createOrganization).toHaveBeenCalledWith({ name: "Norte" });
});

it("keeps the join flow when organization creation is disabled", async () => {
  await openPicker(null, []);
  expect(await screen.findByText("Todavía no estás en el equipo")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Crear restaurante" })).toBeNull();
});
