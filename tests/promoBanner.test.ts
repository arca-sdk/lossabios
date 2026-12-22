// @vitest-environment jsdom
import { createElement, type ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { PromoBanner } from "../src/components/promo-banner";

const notice = {
  _id: "lunch",
  message: "Este domingo 20 de diciembre estamos cerrados al medio día por un evento privado.",
  startDate: "2026-12-14",
  endDate: "2026-12-20",
};

let notices: (typeof notice)[] | undefined;
let pathname: string;
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: notices }) }));
vi.mock("@convex-dev/react-query", () => ({ convexQuery: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  useLocation: () => pathname,
  Link: ({ to, ...props }: ComponentProps<"a"> & { to: string }) =>
    createElement("a", { href: to, ...props }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-14T15:00:00-03:00"));
  pathname = "/menu";
  notices = [notice];
});

afterEach(() => {
  cleanup();
  for (const cookie of document.cookie.split("; ")) {
    document.cookie = `${cookie.split("=")[0]}=; Max-Age=0; path=/`;
  }
  vi.useRealTimers();
});

it("switches from the 2x1 offer to the order deadline as December 14 starts", () => {
  vi.setSystemTime(new Date("2026-12-13T23:59:59.999-03:00"));
  render(createElement(PromoBanner));
  expect(screen.getByRole("link").textContent).toContain("hasta el 13/12 inclusive");
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole("link").textContent).toContain("pedidos hasta el");
  expect(screen.queryByText(/2x1/)).toBeNull();
});

it("shows Navidad immediately and adds live notices below it", () => {
  notices = undefined;
  const view = render(createElement(PromoBanner));
  const menu = screen.getByRole("link");
  expect(menu.getAttribute("href")).toBe("/navidad");

  notices = [notice];
  view.rerender(createElement(PromoBanner));
  const rows = screen.getAllByRole("region");
  expect(rows).toHaveLength(2);
  expect(rows[0].contains(menu)).toBe(true);
  expect(rows[1].textContent).toContain(notice.message);

  pathname = "/navidad/pedido/123";
  view.rerender(createElement(PromoBanner));
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByRole("region").textContent).toContain(notice.message);
});

it("remembers each dismissal independently across visits", () => {
  const view = render(createElement(PromoBanner));
  fireEvent.click(screen.getByRole("button", { name: /Cerrar anuncio de Navidad/ }));
  view.unmount();
  render(createElement(PromoBanner));
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Cerrar aviso/ }));
  expect(screen.queryByRole("region")).toBeNull();
});

it("expands extra notices and fills a dismissed row without hiding Navidad", () => {
  notices = [notice, { ...notice, _id: "dinner", message: "Abrimos a las 20." }];
  render(createElement(PromoBanner));
  expect(screen.getAllByRole("region")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Ver 1 aviso más" }));
  expect(screen.getAllByRole("region")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "Ver menos" }));
  fireEvent.click(screen.getByRole("button", { name: /Cerrar aviso: Este domingo/ }));
  expect(screen.getAllByRole("region")).toHaveLength(2);
  expect(screen.getByRole("link")).toBeTruthy();
  expect(screen.getByRole("region", { name: /Abrimos/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /más/ })).toBeNull();
});

it("expires the second row at restaurant midnight, then the Christmas offer", () => {
  vi.setSystemTime(new Date("2026-12-20T23:59:59-03:00"));
  render(createElement(PromoBanner));
  expect(screen.getAllByRole("region")).toHaveLength(2);
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getAllByRole("region")).toHaveLength(1);
  expect(screen.getByRole("link")).toBeTruthy();
  act(() => vi.advanceTimersByTime(86_400_000));
  expect(screen.queryByRole("region")).toBeNull();
});

it("invites menu visitors from Christmas pickup through January, without interrupting orders", () => {
  notices = [];
  vi.setSystemTime(new Date("2026-12-23T23:59:59-03:00"));
  const view = render(createElement(PromoBanner));
  expect(screen.queryByRole("link")).toBeNull();
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByRole("link").getAttribute("href")).toBe("/opinion");
  pathname = "/navidad/pedido/123";
  view.rerender(createElement(PromoBanner));
  expect(screen.queryByRole("link")).toBeNull();
  pathname = "/menu";
  vi.setSystemTime(new Date("2027-01-31T23:59:59-03:00"));
  view.rerender(createElement(PromoBanner));
  expect(screen.getByRole("link")).toBeTruthy();
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole("link")).toBeNull();
});
