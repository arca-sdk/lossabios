// @vitest-environment jsdom
import { createElement, type ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoticeIndicators, PromoBanner } from "../src/components/promo-banner";
import type { NoticeIndicator } from "../convex/lib/notices";

const notice = {
  _id: "lunch",
  message: "Este domingo 20 de diciembre estamos cerrados al medio día por un evento privado.",
  startDate: "2026-12-14",
  endDate: "2026-12-20",
};

const vacation = {
  _id: "vacation",
  message: "Del lunes 28 de diciembre al martes 5 de enero estamos cerrados por vacaciones",
  shortMessage: "Cerrado por vacaciones",
  startDate: "2026-12-28",
  endDate: "2027-01-05",
  display: "popup",
};

const indicator: NoticeIndicator = {
  label: "Cerrado por vacaciones",
  color: "red",
  startDate: vacation.startDate,
  endDate: vacation.endDate,
};
const page = () => createElement(PromoBanner, {}, createElement("header", {}, createElement(NoticeIndicators)));

let notices: (typeof notice & { display?: string; shortMessage?: string; indicator?: NoticeIndicator })[] | undefined;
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

it("shows the full popup even after dismissing its banner and remembers it for the local day", () => {
  vi.setSystemTime(new Date("2026-12-28T23:30:00-03:00"));
  notices = [{ ...vacation, display: "banner" }];
  const view = render(createElement(PromoBanner));
  fireEvent.click(screen.getByRole("button", { name: /Cerrar aviso/ }));

  notices = [vacation];
  view.rerender(createElement(PromoBanner));
  expect(screen.getByRole("dialog", { name: "Aviso importante", description: vacation.message })).toBeTruthy();
  expect(screen.queryByText(vacation.shortMessage)).toBeNull();
  expect(screen.queryByRole("region", { hidden: true })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  view.unmount();

  pathname = "/reserva";
  const sameDay = render(createElement(PromoBanner));
  expect(screen.queryByRole("dialog")).toBeNull();
  sameDay.unmount();

  vi.setSystemTime(new Date("2026-12-29T00:01:00-03:00"));
  render(createElement(PromoBanner));
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("combines simultaneous popups without using banner slots or dismissing other messages", () => {
  const popup = { ...notice, display: "popup", _id: "special", message: "Cerramos temprano." };
  notices = [popup, notice, { ...popup, _id: "other", message: "Abrimos mañana." }];
  render(createElement(PromoBanner));
  const dialog = screen.getByRole("dialog", { name: "Avisos importantes" });
  expect(dialog.textContent).toContain(popup.message);
  expect(dialog.textContent).toContain("Abrimos mañana.");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getAllByRole("region")).toHaveLength(2);
  expect(screen.getByRole("link")).toBeTruthy();
  expect(screen.getByRole("region", { name: /Este domingo/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /más/ })).toBeNull();
});

it("removes an open popup when its notice changes or expires", () => {
  vi.setSystemTime(new Date("2027-01-05T23:59:59-03:00"));
  notices = [vacation];
  const view = render(createElement(PromoBanner));
  expect(screen.getByRole("dialog")).toBeTruthy();
  notices = [{ ...vacation, display: "banner" }];
  view.rerender(createElement(PromoBanner));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("region")).toBeTruthy();
  notices = [vacation];
  view.rerender(createElement(PromoBanner));
  expect(screen.getByRole("dialog")).toBeTruthy();
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("reopens a dismissed popup from the header across visits without resetting its cookie", () => {
  vi.setSystemTime(new Date("2026-12-28T12:00:00-03:00"));
  notices = [{ ...vacation, indicator }];
  const view = render(page());
  expect(screen.queryByRole("button", { name: /Ver aviso/, hidden: true })).toBeNull();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  const button = screen.getByRole("button", { name: /Cerrado por vacaciones/ });
  expect(button.closest("header")).toBeTruthy();
  const cookie = document.cookie;
  fireEvent.click(button);
  expect(screen.getByRole("dialog", { description: vacation.message })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  expect(document.cookie).toBe(cookie);
  view.unmount();

  pathname = "/reserva";
  const next = render(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Ver aviso/ }));
  notices = [{ ...vacation, message: "Reabrimos el miércoles.", indicator }];
  next.rerender(page());
  expect(screen.getByRole("dialog", { description: "Reabrimos el miércoles." })).toBeTruthy();
  notices = [];
  next.rerender(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /Ver aviso/ })).toBeNull();
});

it("starts and expires the indicator at Argentina midnight even when the banner was closed early", () => {
  vi.setSystemTime(new Date("2026-12-27T23:59:59-03:00"));
  notices = [{
    ...vacation,
    display: "banner",
    startDate: "2026-12-20",
    indicator: { ...indicator, endDate: "2026-12-28" },
  }];
  render(page());
  fireEvent.click(screen.getByRole("button", { name: /Cerrar aviso/ }));
  expect(screen.queryByRole("button", { name: /Ver aviso/ })).toBeNull();
  act(() => vi.advanceTimersByTime(1000));
  fireEvent.click(screen.getByRole("button", { name: /Ver aviso/ }));
  expect(screen.getByRole("dialog", { description: vacation.message })).toBeTruthy();
  act(() => vi.advanceTimersByTime(86_400_000));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /Ver aviso/ })).toBeNull();
  expect(screen.queryByRole("region")).toBeNull();
});

it("opens only the chosen notice after a combined popup and follows indicator edits", () => {
  vi.setSystemTime(new Date("2026-12-29T12:00:00-03:00"));
  notices = [
    { ...vacation, indicator },
    { ...vacation, _id: "special", message: "Nuevo menú disponible." },
  ];
  const view = render(page());
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  expect(screen.getAllByRole("button", { name: /Ver aviso/ })).toHaveLength(1);
  notices = [notices[0], {
    ...notices[1],
    indicator: { ...indicator, label: "Menú de verano", color: "green" },
  }];
  view.rerender(page());
  fireEvent.click(screen.getByRole("button", { name: /Menú de verano/ }));
  expect(screen.getByRole("dialog", { description: "Nuevo menú disponible." })).toBeTruthy();
  notices = [notices[0], { ...notices[1], indicator: undefined }];
  view.rerender(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: /Cerrado por vacaciones/ })).toBeTruthy();
});
