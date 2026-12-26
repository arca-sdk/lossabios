// @vitest-environment jsdom
import { createElement, type ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route as Cancel } from "@/routes/reserva_.cancelar.$token";
import { Route as Order } from "@/routes/navidad_.pedido.$token";

const mutation = vi.fn();
const action = vi.fn();
const convexClient = { mutation, action };
let snapshot: unknown;
let search = {};
let domain: string | undefined;
vi.mock("@/lib/site-host", () => ({ currentDomain: () => domain }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({
    options,
    useParams: () => ({ token: "a".repeat(43) }),
    useSearch: () => search,
    useLoaderData: () => snapshot,
    useRouteContext: () => ({ convexClient }),
  }),
  Link: "a",
}));

const restaurant = { slug: "cafe", name: "Café", address: "Centro", whatsapp: "5491123456789" };
const booking = {
  restaurant, name: "Ana", people: 2, date: "2026-12-27", time: "12:30", state: "confirmed",
};
const order = {
  restaurant, name: "Ana", phone: "5491123456789", status: "active",
  lines: [{ combo: "sushi", quantity: 1, vegan: false }], total: 75000,
  paymentMethod: "mercadopago", paymentStatus: "unpaid", pickup: { date: "2026-12-24", time: "15:00" },
};

function open(route: typeof Cancel | typeof Order, initial: unknown) {
  vi.useFakeTimers();
  snapshot = initial;
  let receive!: (value: unknown) => void;
  const client = new QueryClient({
    defaultOptions: {
      queries: { queryFn: () => new Promise((resolve) => { receive = resolve; }) },
    },
  });
  render(createElement(QueryClientProvider, { client }, createElement(route.options.component as ComponentType)));
  return async (value: unknown) => {
    await act(async () => {
      receive(value);
      await vi.advanceTimersByTimeAsync(10);
    });
  };
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.useRealTimers();
  domain = undefined;
  search = {};
});

it("shows the booking but waits for a live answer before allowing cancellation", async () => {
  const receive = open(Cancel, booking);
  expect(screen.getByText(/A nombre de Ana/)).toBeTruthy();
  const cancel = screen.getByRole<HTMLButtonElement>("button", { name: "Cancelar reserva" });
  expect(cancel.disabled).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
  expect(screen.getByRole("alert").textContent).toContain("actualizar");
  await receive({ ...booking, name: "Luz" });
  expect(screen.getByText(/A nombre de Luz/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(cancel.disabled).toBe(false);
  mutation.mockReturnValue(new Promise(() => {}));
  fireEvent.click(cancel);
  await act(async () => { await vi.advanceTimersByTimeAsync(15_100); });
  expect(mutation).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert").textContent).toContain("cancelación");
});

it("keeps checkout unavailable until a live order replaces a stale payment status", async () => {
  const receive = open(Order, order);
  const pay = screen.getByRole<HTMLButtonElement>("button", { name: "Pagar con Mercado Pago" });
  expect(pay.disabled).toBe(true);
  await receive({ ...order, paymentStatus: "paid" });
  expect(screen.getByText("¡Pedido confirmado!")).toBeTruthy();
  expect(screen.queryByText("Pagar con Mercado Pago")).toBeNull();
  expect(action.mock.calls.length).toBe(0);
});

it.each([undefined, "cafe.example"])("skips payment reconciliation for a rejected link on %s", async (host) => {
  domain = host;
  search = { payment_id: 123 };
  action.mockResolvedValue(undefined);
  const receive = open(Order, null);
  expect(screen.getByText("Este link no es válido")).toBeTruthy();
  expect(action.mock.calls.length).toBe(0);
  await receive(order);
  expect(action).toHaveBeenCalledTimes(1);
});
