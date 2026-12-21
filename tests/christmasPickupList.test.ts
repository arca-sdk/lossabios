// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/admin._authed._admin.navidad";

vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated: true }) }));
vi.mock("@convex-dev/react-query", () => ({
  convexQuery: () => ({ queryKey: ["orders"], queryFn: vi.fn(), enabled: false }),
  useConvexMutation: () => vi.fn(),
}));

afterEach(cleanup);

function renderPickup(paymentMethod: "mercadopago" | "transfer") {
  const client = new QueryClient();
  client.setQueryData(["orders"], [{
    _id: "order",
    _creationTime: Date.UTC(2026, 11, 10),
    number: 14,
    name: "Ana",
    phone: "5491112345678",
    pickup: { date: "2026-12-24", time: "16:30" },
    status: "active",
    paymentStatus: "paid",
    paymentMethod,
    lines: [{ combo: "sushi", quantity: 2, vegan: false }],
    total: 150000,
    notes: "Retira Valeria",
    whatsapp: { status: "read" },
  }]);

  render(createElement(QueryClientProvider, {
    client,
    children: createElement(Route.options.component!),
  }));
}

it.each([
  ["mercadopago", "Pagado con Mercado Pago"],
  ["transfer", "Pago manual recibido"],
] as const)("identifies a paid %s order with details closed", (method, label) => {
  renderPickup(method);
  expect(screen.getByRole("button", { name: "Detalles", expanded: false })).toBeTruthy();
  expect(screen.getByText(label)).toBeTruthy();
});

it("shows the agreed time, total and pickup notes even with order details closed", () => {
  renderPickup("mercadopago");
  expect(screen.getByText("16:30").closest("h2")).toBeTruthy();
  expect(screen.getByText("$150.000")).toBeTruthy();
  expect(screen.getByText(/Retira Valeria/)).toBeTruthy();
  expect(screen.queryByText("Leída")).toBeNull();
  const details = screen.getByRole("button", { name: "Detalles" });
  fireEvent.click(details);
  expect(screen.getByText("Leída")).toBeTruthy();
  expect(screen.getByText("$150.000")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Editar notas" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Retira Luis" } });
  fireEvent.click(details);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByText(/Retira Valeria/)).toBeTruthy();
  fireEvent.click(details);
  expect(screen.getByDisplayValue("Retira Luis")).toBeTruthy();
});
