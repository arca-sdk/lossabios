// @vitest-environment jsdom
import { createElement, type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { Route } from "../src/routes/opinion";

const mutation = vi.fn();
let origen = "menu";
vi.mock("@tanstack/react-router", () => ({
  useHydrated: () => true,
  createFileRoute: () => (options: object) => ({
    options,
    useSearch: () => ({ origen }),
    useRouteContext: () => ({ convexClient: { mutation } }),
  }),
  Link: ({ to, ...props }: ComponentProps<"a"> & { to: string }) =>
    createElement("a", { href: to, ...props }),
}));
vi.mock("../src/lib/monitoring", () => ({ reportUnexpected: vi.fn() }));

function show() {
  render(createElement(Route.options.component!));
}

afterEach(() => {
  cleanup();
  mutation.mockReset();
  origen = "menu";
  document.documentElement.dataset.lang = "es";
});

it("keeps every ordering option to a single choice without extra questions", async () => {
  mutation.mockResolvedValue(null);
  show();
  const options = screen.getAllByRole("radio");
  expect(options).toHaveLength(4);
  for (const option of options) {
    fireEvent.click(option);
    expect(screen.getByRole("textbox", { name: /opcional/ }).hasAttribute("required")).toBe(false);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("spinbutton")).toBeNull();
  }
  fireEvent.click(screen.getByText("Retiro en el local"));
  fireEvent.click(screen.getByText("Enviar opinión"));
  await screen.findByText("¡Gracias! Ya recibimos tu opinión.");
  expect(screen.queryByText("No, gracias")).toBeNull();
  expect(screen.getByText("Volver al menú").closest("a")?.getAttribute("href")).toBe("/menu");
  expect(mutation).toHaveBeenCalledTimes(1);
  const [fn, args] = mutation.mock.calls[0];
  expect(getFunctionName(fn)).toBe("feedback:submit");
  expect(args).toStrictEqual({
    source: "menu",
    service: "pickup",
    comment: undefined,
    categories: [],
    requestId: expect.any(String),
  });
});

it("saves optional survey notes separately from the suggestion draft", async () => {
  mutation.mockResolvedValue(null);
  show();
  fireEvent.click(screen.getByText("Envío a domicilio"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Para el almuerzo  " } });
  fireEvent.click(screen.getByText("Dejar una idea"));
  expect(screen.getByRole("textbox")).toHaveProperty("value", "");
  fireEvent.click(screen.getByText("Pedidos online"));
  fireEvent.click(screen.getByText("Enviar opinión"));
  await screen.findByText("¡Gracias! Ya recibimos tu opinión.");
  expect(mutation.mock.calls[0][1]).toMatchObject({
    service: "delivery",
    comment: "Para el almuerzo",
  });
});

it("keeps consent separate and only retries the signup after a signup failure", async () => {
  origen = "mesa";
  mutation
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(null);
  show();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Más flan" } });
  fireEvent.click(screen.getByText("Enviar opinión"));
  const join = (await screen.findByText("Quiero recibir el aviso")).closest("button")!;
  expect(join.disabled).toBe(true);
  const phone = screen.getByRole("textbox");
  fireEvent.change(phone, { target: { value: "123" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(join);
  expect(mutation).toHaveBeenCalledTimes(1);
  expect(mutation.mock.calls[0][1]).toMatchObject({
    source: "mesa",
    comment: "Más flan",
    categories: [],
  });
  fireEvent.change(phone, { target: { value: "11 1234-5678" } });
  fireEvent.click(join);
  await screen.findByText(/No pudimos confirmar/);
  fireEvent.click(join);
  await screen.findByText(/¡Listo!/);
  expect(mutation).toHaveBeenCalledTimes(3);
  for (const [fn, args] of mutation.mock.calls.slice(1)) {
    expect(getFunctionName(fn)).toBe("feedback:subscribe");
    expect(args).toEqual({ phone: "11 1234-5678", consent: true, language: "es" });
  }
});

it("reuses the request id on retry and keeps suggestions independent of ordering", async () => {
  mutation.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(null);
  show();
  fireEvent.click(screen.getByText("Usaría las dos opciones"));
  fireEvent.click(screen.getByText("Dejar una idea"));
  fireEvent.click(screen.getByText("Más postres"));
  fireEvent.click(screen.getByText("Enviar opinión"));
  await screen.findByText(/No pudimos confirmar/);
  fireEvent.click(screen.getByText("Enviar opinión"));
  await waitFor(() => expect(mutation).toHaveBeenCalledTimes(2));
  expect(mutation.mock.calls[0][1]).toEqual(mutation.mock.calls[1][1]);
  expect(mutation.mock.calls[1][1]).toMatchObject({ categories: ["desserts"] });
});

it("keeps the selected language and excludes follow-ups for a negative vote", async () => {
  document.documentElement.dataset.lang = "zh";
  mutation.mockResolvedValue(null);
  show();
  fireEvent.click(screen.getByText("目前都不需要"));
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByText("送出意見"));
  await screen.findByText("謝謝！我們已收到你的意見。");
  expect(mutation.mock.calls[0][1]).toMatchObject({ service: "neither" });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "11 1234-5678" } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("我要收到通知"));
  await screen.findByText(/已加入通知名單/);
  expect(mutation.mock.calls[1][1].language).toBe("zh");
});
