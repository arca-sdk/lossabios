// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/admin._authed._admin.integrations";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("convex/react", () => ({
  useAction: () => save,
  useConvexAuth: () => ({ isAuthenticated: true }),
}));
vi.mock("@convex-dev/react-query", () => ({
  convexQuery: () => ({ queryKey: ["integration"], enabled: false }),
}));

async function openSettings(needsProfile = false) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const client = new QueryClient();
  client.setQueryData(["integration"], {
    orgId: "org_norte",
    version: 1,
    canSave: true,
    needsProfile,
    webhooks: {
      payment: "https://site.example/payment?restaurant=norte",
      whatsapp: "https://site.example/whatsapp?restaurant=norte",
    },
    payment: { descriptor: "NORTE", hasToken: true, hasSecret: true },
    siteUrl: "https://norte.example",
  });
  const root = createRootRoute({
    beforeLoad: () => ({
      orgId: "org_norte",
      isAdmin: true,
      isPrimary: false,
      restaurantName: "Norte",
    }),
  });
  Object.assign(Route.options, { getParentRoute: () => root, path: "/admin/integrations" });
  const router = createRouter({
    routeTree: root.addChildren([Route]),
    history: createMemoryHistory({ initialEntries: ["/admin/integrations"] }),
  });
  await router.load();
  render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(RouterProvider, { router }),
    }),
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
it("requires a profile before showing the restaurant webhooks", async () => {
  await openSettings(true);
  expect(await screen.findByText("guardá el sitio")).toBeTruthy();
  expect(screen.queryByLabelText("API key")).toBeNull();
});
it("can rotate the token without redisplaying or replacing the signing secret", async () => {
  await openSettings();
  const token = await screen.findByLabelText<HTMLInputElement>("Access token");
  expect(token.type).toBe("password");
  expect(token.value).toBe("");
  const form = within(token.closest("form")!);
  expect(form.getByText("https://site.example/payment?restaurant=norte")).toBeTruthy();
  fireEvent.change(token, { target: { value: "replacement" } });
  fireEvent.click(form.getByText("Guardar Mercado Pago"));
  expect(await form.findByText(/Cambios guardados/)).toBeTruthy();
  expect(token.value).toBe("");
  expect(save).toHaveBeenCalledWith({
    version: 1,
    expectedOrgId: "org_norte",
    input: { payment: { descriptor: "NORTE", token: "replacement", secret: "" } },
  });
});
it("sets up YCloud independently and shows the correct template links", async () => {
  await openSettings();
  const key = await screen.findByLabelText("API key");
  const form = within(key.closest("form")!);
  expect(form.getByText("https://norte.example/reserva/cancelar/{{1}}")).toBeTruthy();
  fireEvent.change(key, { target: { value: "newkey" } });
  fireEvent.change(form.getByLabelText("Secreto del webhook"), { target: { value: "signing" } });
  fireEvent.change(form.getByLabelText("Número de WhatsApp"), {
    target: { value: "+541111111111" },
  });
  fireEvent.change(form.getAllByLabelText("Sin notas")[0], { target: { value: "booking" } });
  fireEvent.change(form.getAllByLabelText("Con notas")[0], { target: { value: "notes" } });
  fireEvent.click(form.getByText("Guardar YCloud"));
  expect(await form.findByText(/Cambios guardados/)).toBeTruthy();
  expect(save).toHaveBeenCalledWith({
    version: 1,
    expectedOrgId: "org_norte",
    input: {
      whatsapp: {
        key: "newkey",
        secret: "signing",
        enabled: true,
        language: "es_AR",
        from: "+541111111111",
        booking: "booking",
        bookingNotes: "notes",
        order: "",
        orderNotes: "",
      },
    },
  });
});
