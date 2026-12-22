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

it("advertises the voucher through December 13 in both languages", () => {
  const lastDay = renderAt("2026-12-13T23:59:59.999-03:00");
  expect(lastDay).toContain("hasta el 13/12 inclusive");
  expect(lastDay).toContain("12月13日（含）");
  expect(renderAt("2026-12-14T00:00:00-03:00")).not.toContain("2x1");
});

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
