// @vitest-environment jsdom
import { createElement, type ComponentType, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Route as Reserva } from "@/routes/reserva";
import { Route as Bookings } from "@/routes/admin._authed._admin.index";
import { Route as Receipt } from "@/routes/navidad_.pedido.$token";
import { Route as Orders } from "@/routes/admin._authed._admin.navidad";

const phone = "+5511999990000";
const data: Record<string, unknown> = {};
vi.mock("@/lib/site-host", () => ({ currentDomain: () => undefined }));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated: true }) }));
vi.mock("@convex-dev/react-query", async (original) => ({
  ...(await original<typeof import("@convex-dev/react-query")>()),
  useConvexMutation: () => vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: readonly [string, string, unknown] }) => ({
    data: data[queryKey[1]] ?? [],
  }),
  useMutation: () => ({}),
}));
vi.mock("@tanstack/react-router", () => ({
  useElementScrollRestoration: () => undefined,
  createFileRoute: () => (options: object) => ({
    options,
    useSearch: () => ({}),
    useParams: () => ({ token: "test" }),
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
  vi.restoreAllMocks();
  vi.useRealTimers();
});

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
  const route = Bookings.options.component as ComponentType;
  const view = render(createElement(route));
  expect(screen.getByText(/WhatsApp no nos permite enviar confirmaciones automáticas/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Escribirle por WhatsApp" })).toBeTruthy();

  data["reservations:listUpcoming"] = { bookings: [{ ...original, repeats: [] }] };
  view.rerender(createElement(route));
  expect(screen.getByText(/No le llegó el WhatsApp/)).toBeTruthy();
  expect(screen.queryByText(/números de ese país/)).toBeNull();

  data["reservations:listUpcoming"] = {
    bookings: [{ ...original, whatsappStatus: "delivered", repeats: [repeat] }],
  };
  view.rerender(createElement(route));
  expect(screen.getByText("Entregada")).toBeTruthy();
  expect(screen.queryByText(/no le llegó la confirmación/)).toBeNull();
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
  render(createElement(Orders.options.component as ComponentType));
  expect(screen.getByText(/números de ese país. El pedido está confirmado/)).toBeTruthy();
});
