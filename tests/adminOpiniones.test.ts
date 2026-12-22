// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { Route } from "../src/routes/admin._authed._admin.opiniones";

const mutate = vi.fn();
let isAdmin = false;
const signups = vi.fn(() => [
  { _id: "3", date: "2026-12-24", phone: "+5491112345678", language: "zh" },
]);
const feedback = [
  {
    _id: "1",
    date: "2026-12-24",
    source: "pedido",
    service: "both",
    status: "new",
    categories: [],
    area: "Almagro",
    comment: "Quiero sushi",
  },
  {
    _id: "2",
    date: "2026-12-25",
    source: "mesa",
    status: "reviewed",
    categories: ["desserts", "variety"],
    comment: "Más tortas",
  },
];

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useRouteContext: () => ({ isAdmin }) }),
}));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: true }),
  usePaginatedQuery: (fn: Parameters<typeof getFunctionName>[0]) => {
    const results = getFunctionName(fn) === "feedback:signups" ? signups() : feedback;
    return { status: "Exhausted", results };
  },
}));
vi.mock("@convex-dev/react-query", () => ({ useConvexMutation: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useMutation: () => ({ mutate }) }));

afterEach(() => {
  cleanup();
  isAdmin = false;
  vi.restoreAllMocks();
  signups.mockReset();
  mutate.mockClear();
});

it("filters counts and responses together and lets staff review without fetching contacts", () => {
  render(createElement(Route.options.component!));
  expect(screen.queryByText("Lista de WhatsApp")).toBeNull();
  expect(signups).not.toHaveBeenCalled();
  expect(screen.getByText(/Respuestas \(2\)/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Categoría/), { target: { value: "desserts" } });
  expect(screen.getByText(/Respuestas \(1\)/)).toBeTruthy();
  expect(screen.getByText("Más tortas")).toBeTruthy();
  expect(screen.queryByText("Quiero sushi")).toBeNull();
  fireEvent.change(screen.getByLabelText("Estado de la opinión"), {
    target: { value: "implemented" },
  });
  expect(mutate).toHaveBeenCalledWith({ id: "2", status: "implemented" });
  fireEvent.change(screen.getByLabelText(/Origen/), { target: { value: "pedido" } });
  expect(screen.getByText(/No hay opiniones/)).toBeTruthy();
});

it("loads signups only when an owner opens the list and confirms removals", async () => {
  isAdmin = true;
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(createElement(Route.options.component!));
  fireEvent.change(screen.getByLabelText(/Categoría/), { target: { value: "desserts" } });
  expect(signups).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Lista de WhatsApp" }));
  await screen.findByRole("dialog");
  expect(screen.getByText(/1234-5678/)).toBeTruthy();
  expect(screen.getByText(/24\/12\/2026 · Chino tradicional/)).toBeTruthy();
  const remove = screen.getByRole("button", { name: "Dar de baja" });
  fireEvent.click(remove);
  expect(confirm).toHaveBeenCalledOnce();
  expect(mutate).not.toHaveBeenCalled();
  fireEvent.click(remove);
  expect(mutate).toHaveBeenCalledWith({ id: "3" });
  fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
  expect(await screen.findByDisplayValue("Más postres")).toBeTruthy();
});

it("explains an empty WhatsApp list", async () => {
  isAdmin = true;
  signups.mockReturnValue([]);
  render(createElement(Route.options.component!));
  fireEvent.click(screen.getByRole("button", { name: "Lista de WhatsApp" }));
  expect(await screen.findByText("Todavía no hay números en la lista.")).toBeTruthy();
  expect(screen.queryByText("Dar de baja")).toBeNull();
});
