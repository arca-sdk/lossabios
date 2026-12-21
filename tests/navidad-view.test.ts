import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

import { Route } from "../src/routes/navidad";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useRouteContext: () => ({}),
    useSearch: () => ({}),
  }),
  useNavigate: () => vi.fn(),
  Link: "a",
}));

afterEach(() => vi.restoreAllMocks());

function renderAt(time: string) {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(time));
  return renderToStaticMarkup(createElement(Route.options.component as ComponentType));
}

it("removes both languages' ordering instructions with the form at midnight", () => {
  const open = renderAt("2026-12-21T23:59:59.999-03:00");
  const closed = renderAt("2026-12-22T00:00:00-03:00");

  for (const text of ["Elegí tus combos", "Pedidos hasta el", "選好套餐", "預訂截止日", "<form"]) {
    expect(open).toContain(text);
    expect(closed).not.toContain(text);
  }
  expect(closed).toContain("Ya cerramos los pedidos de Navidad");
  expect(closed).toContain("聖誕預訂已截止");
  expect(closed).toContain("https://api.whatsapp.com/send/");
});
