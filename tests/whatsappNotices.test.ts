// @vitest-environment jsdom
import { createElement, type ComponentType, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Route as Reserva } from "@/routes/reserva";
import { Route as Bookings } from "@/routes/admin._authed._admin.index";
import { Route as Receipt } from "@/routes/navidad_.pedido.$token";
import { Route as Orders } from "@/routes/admin._authed._admin.navidad";

const phone = "+5511999990000";
const data: Record<string, unknown> = {};
const save = vi.fn();
vi.mock("@/components/christmas-order-form", () => ({
  ChristmasOrderDialog: ({ open, onAdded }: { open: boolean; onAdded: (number: number) => void }) =>
    open ? createElement("button", { onClick: () => onAdded(7) }, "Guardar pedido") : null,
}));
vi.mock("@/lib/site-host", () => ({ currentDomain: () => undefined }));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated: true }) }));
vi.mock("@convex-dev/react-query", async (original) => ({
  ...(await original<typeof import("@convex-dev/react-query")>()),
  useConvexMutation: (fn: FunctionReference<"mutation">) =>
    getFunctionName(fn) === "reservations:setConfirmationResolved" ? save : vi.fn(),
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: ({ queryKey }: { queryKey: readonly [string, string, unknown] }) => ({
    data: data[queryKey[1]] ?? [],
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  useElementScrollRestoration: () => undefined,
  useRouteContext: () => ({ isPrimary: true }),
  createFileRoute: () => (options: object) => ({
    options,
    useSearch: () => ({}),
    useParams: () => ({ token: "test" }),
    useLoaderData: () => undefined,
    useRouteContext: () => ({
      isPrimary: true,
      convexClient: { mutation: async () => ({ reservationId: "test", phone }) },
    }),
  }),
  Link: ({ children }: { children: ReactNode }) => children,
}));

beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-14T12:00:00-03:00"));
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  save.mockReset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function renderAdmin(component: ComponentType) {
  const client = new QueryClient();
  const page = () => createElement(QueryClientProvider, { client }, createElement(component));
  const view = render(page());
  return () => view.rerender(page());
}

it.each([true, false])("explains only a reported country restriction to the guest (%s)", async (restricted) => {
  data["reservations:confirmation"] = {
    whatsappStatus: "failed",
    whatsappFailureReason: restricted ? "country_restricted" : undefined,
  };
  render(createElement(Reserva.options.component as ComponentType));
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("WhatsApp"), { target: { value: phone } });
  fireEvent.click(screen.getByLabelText("Fecha"));
  fireEvent.click(await screen.findByText("20"));
  fireEvent.click(screen.getByRole("radio", { name: "22:00" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar reserva" }));

  await screen.findByText("¡Reserva confirmada!");
  expect(screen.getByText(/Tu reserva está confirmada/)).toBeTruthy();
  expect(!!screen.queryByText(/automáticas por WhatsApp a números de tu país/)).toBe(restricted);
  expect(!!screen.queryByText(/Si el número está mal/)).toBe(!restricted);
  expect(screen.getByRole("link", { name: "escribinos por WhatsApp" })).toBeTruthy();
});

it("shows staff the latest matching failure and clears it when a matching send arrives", () => {
  const original = {
    _id: "first", _creationTime: 1, name: "Ana", people: 2, phone, date: "2026-12-15",
    time: "12:00", status: "confirmed", whatsappStatus: "failed", whatsappError: "131026",
  };
  const repeat = {
    ...original, _id: "second", _creationTime: 2, whatsappError: "130497 · Restricted",
  };
  data["reservations:listUpcoming"] = { bookings: [{ ...original, repeats: [repeat] }] };
  const refresh = renderAdmin(Bookings.options.component as ComponentType);
  expect(screen.getByRole("heading", { name: /WhatsApp bloqueó el envío automático a Brasil \(\+55\)/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Escribirle por WhatsApp" })).toBeTruthy();

  // The next submission couldn't be sent at all. Don't reuse the previous rejection.
  const unsent = {
    ...repeat, _id: "third", _creationTime: 3, whatsappStatus: "not_configured", whatsappError: undefined,
  };
  data["reservations:listUpcoming"] = { bookings: [{ ...original, repeats: [repeat, unsent] }] };
  refresh();
  expect(screen.getByRole("heading", { name: /WhatsApp no está configurado/ })).toBeTruthy();
  expect(screen.queryByText(/Brasil \(\+55\)/)).toBeNull();

  data["reservations:listUpcoming"] = { bookings: [{ ...original, repeats: [] }] };
  refresh();
  expect(screen.getByText(/No le llegó el WhatsApp/)).toBeTruthy();
  expect(screen.queryByText(/Brasil \(\+55\)/)).toBeNull();

  data["reservations:listUpcoming"] = {
    bookings: [{ ...original, whatsappStatus: "delivered", repeats: [repeat] }],
  };
  refresh();
  expect(screen.getByText("Entregada")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Confirmaciones pendientes" })).toBeNull();
});

it("resolves the latest failed send from the notice and keeps undo in the booking", async () => {
  const booking = {
    _id: "original", _creationTime: 1, name: "Ana", people: 2, phone, date: "2026-12-15",
    time: "12:00", status: "confirmed", whatsappStatus: "failed", whatsappError: "130497",
  };
  const latest = { ...booking, _id: "repeat", _creationTime: 2 };
  const list = (resolved: boolean) => ({
    bookings: [{ ...booking, repeats: [{
      ...latest, confirmationResolvedAt: resolved ? Date.now() : undefined,
    }] }],
  });
  data["reservations:listUpcoming"] = list(false);
  const refresh = renderAdmin(Bookings.options.component as ComponentType);
  const notice = within(screen.getByRole("region", { name: "Confirmaciones pendientes" }));
  expect(notice.getByText("Ana")).toBeTruthy();
  expect(notice.getByText(/15\/12 · 12:00 hs · 2 personas/)).toBeTruthy();
  expect(notice.getByText(/Brasil \(\+55\)/)).toBeTruthy();
  expect(notice.getByRole("link", { name: "Escribirle por WhatsApp" }).getAttribute("href"))
    .toContain("5511999990000");
  expect(save).not.toHaveBeenCalled();
  save.mockImplementation(async ({ resolved }) => {
    data["reservations:listUpcoming"] = list(resolved);
    refresh();
  });
  fireEvent.click(notice.getByRole("button", { name: "Quitar de pendientes" }));
  const undo = await screen.findByRole("button", { name: "Deshacer" });
  expect(save.mock.calls[0][0]).toEqual({ id: "repeat", expectedStatus: "failed", resolved: true });
  expect(screen.queryByRole("region", { name: "Confirmaciones pendientes" })).toBeNull();
  expect(screen.getByText("No le llegó el WhatsApp automático.")).toBeTruthy();
  fireEvent.click(undo);
  await screen.findByRole("region", { name: "Confirmaciones pendientes" });
  expect(save.mock.calls[1][0].resolved).toBe(false);

  // Another staff member resolved it. The original reason and undo remain in the row.
  data["reservations:listUpcoming"] = list(true);
  refresh();
  fireEvent.click(screen.getByRole("button", { name: /Ana.*No le llegó el WhatsApp automático/ }));
  expect(screen.getByText(/Brasil \(\+55\).*quitó el aviso de la lista de pendientes/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Deshacer" })).toBeTruthy();
});

it("distinguishes an unsent WhatsApp from failed delivery after follow-up", () => {
  data["reservations:listUpcoming"] = { bookings: [{
    _id: "one", _creationTime: 1, name: "Ana", people: 2, phone, date: "2026-12-15",
    time: "12:00", status: "confirmed", whatsappStatus: "not_configured", repeats: [],
    confirmationResolvedAt: Date.now(),
  }] };
  renderAdmin(Bookings.options.component as ComponentType);
  expect(screen.getByText("No se envió el WhatsApp automático.")).toBeTruthy();
});

it("keeps the warning and offers retry when saving fails", async () => {
  data["reservations:listUpcoming"] = { bookings: [{
    _id: "one", _creationTime: 1, name: "Ana", people: 2, phone, date: "2026-12-15",
    time: "12:00", status: "confirmed", whatsappStatus: "not_configured", repeats: [],
  }] };
  save.mockRejectedValueOnce(new Error("offline"));
  renderAdmin(Bookings.options.component as ComponentType);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Quitar de pendientes" });
  fireEvent.click(button);
  await screen.findByText(/No se pudo guardar/);
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(screen.getByText(/El envío automático de WhatsApp no está configurado/)).toBeTruthy();
  expect(screen.queryByText("Deshacer")).toBeNull();
});

it("lists only outstanding confirmations and lets staff reach every warning", () => {
  const item = {
    _creationTime: 1, people: 2, phone, date: "2026-12-15", time: "12:00",
    status: "confirmed", whatsappStatus: "failed", whatsappError: "130497", repeats: [],
  };
  data["reservations:listUpcoming"] = { bookings: [
    ...["Ana", "Bea", "Caro", "Dani"].map((name) => ({ ...item, _id: name, name })),
    { ...item, _id: "cancelled", name: "Eva", status: "cancelled" },
    { ...item, _id: "handled", name: "Flor", confirmationResolvedAt: Date.now() },
    { ...item, _id: "manual", name: "Inés", whatsappStatus: "skipped" },
  ] };
  renderAdmin(Bookings.options.component as ComponentType);
  const notice = within(screen.getByRole("region", { name: "Confirmaciones pendientes" }));
  expect(notice.getByRole("heading", { name: /A 4 clientes/ })).toBeTruthy();
  expect(notice.getAllByRole("listitem")).toHaveLength(3);
  fireEvent.click(notice.getByRole("button", { name: "Ver 1 más" }));
  expect(notice.getAllByRole("button", { name: "Quitar de pendientes" })).toHaveLength(4);
  expect(notice.getByRole("group", { name: "Confirmación de Dani" })).toBeTruthy();
  expect(notice.queryByText(/Eva|Flor|Inés/)).toBeNull();
});

it("explains the same restriction on a paid order and its admin row", () => {
  const order = {
    _id: "test", _creationTime: Date.now(), number: 1, name: "Ana", phone,
    status: "active", paymentMethod: "mercadopago", paymentStatus: "paid",
    pickup: { date: "2026-12-24", time: "16:30" },
    lines: [{ combo: "sushi", quantity: 1, vegan: false }], total: 75000,
  };
  data["christmasOrders:byToken"] = {
    ...order, whatsapp: "failed", whatsappFailureReason: "country_restricted",
  };
  render(createElement(Receipt.options.component as ComponentType));
  expect(screen.getByText("¡Pedido confirmado!")).toBeTruthy();
  expect(screen.getByText(/automáticas por WhatsApp a números de tu país/)).toBeTruthy();
  expect(screen.queryByText(/Si el número está mal/)).toBeNull();

  data["christmasOrders:list"] = [{ ...order, whatsapp: { status: "failed", error: "130497" } }];
  renderAdmin(Orders.options.component as ComponentType);
  expect(screen.getByText(/números de ese país. El pedido está confirmado/)).toBeTruthy();
});

it("only offers the staff summary while the newly added order is awaiting pickup", async () => {
  const order = {
    _id: "test", _creationTime: 1, number: 7, name: "Ana", phone,
    status: "active", paymentMethod: "transfer", paymentStatus: "paid",
    pickup: { date: "2026-12-24", time: "16:30" },
    lines: [{ combo: "sushi", quantity: 1, vegan: false }], total: 75000,
  };
  data["christmasOrders:list"] = [];
  const refresh = renderAdmin(Orders.options.component as ComponentType);
  fireEvent.click(screen.getByText("Agregar pedido"));
  fireEvent.click(await screen.findByText("Guardar pedido"));
  const summary = () => screen.queryByRole("link", { name: "Mandarle el resumen por WhatsApp" });
  expect(summary()).toBeNull();
  data["christmasOrders:list"] = [{ ...order, paymentStatus: "unpaid" }];
  refresh();
  expect(summary()?.getAttribute("href")).toContain(encodeURIComponent("cuando recibamos el pago"));
  data["christmasOrders:list"] = [order];
  refresh();
  expect(summary()?.getAttribute("href")).toContain(encodeURIComponent("Recibimos tu pago"));
  for (const change of [
    { status: "cancelled" }, { paymentStatus: "refunded" }, { pickedUpAt: Date.now() },
  ]) {
    data["christmasOrders:list"] = [{ ...order, ...change }];
    refresh();
    expect(summary()).toBeNull();
  }
  data["christmasOrders:list"] = [];
  refresh();
  expect(summary()).toBeNull();
});
