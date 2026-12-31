// @vitest-environment jsdom
import { createElement, type ComponentType } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { BookingClosure } from "../src/lib/booking-closures";
import { Route } from "../src/routes/reserva";

let closures: BookingClosure[] | undefined;
let isError: boolean;
const refetch = vi.fn();
const mutation = vi.fn();
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: closures, isError, refetch }) }));
vi.mock("@convex-dev/react-query", () => ({ convexQuery: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({
    options,
    useRouteContext: () => ({ convexClient: { mutation } }),
  }),
  Link: "a",
}));

const Reserva = Route.options.component as ComponentType;
const sunday: BookingClosure = {
  date: "2026-12-20",
  services: ["lunch"],
  reason: "private_event",
};

beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-14T12:00:00-03:00"));
  closures = [sunday];
  isError = false;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function time(name: string) {
  return screen.getByRole<HTMLInputElement>("radio", { name });
}

async function pickDay(day: string) {
  fireEvent.click(screen.getByLabelText("Fecha"));
  fireEvent.click(await screen.findByText(day));
}

it("replaces a closed lunch with the reason and reopens the calendar", async () => {
  render(createElement(Reserva));
  expect(screen.getAllByRole("radio")).toHaveLength(12);
  fireEvent.click(time("14:00"));
  await pickDay("20");
  expect(screen.getByText("Almuerzo no disponible por un evento privado")).toBeTruthy();
  expect(screen.queryByRole("radio", { name: "14:00" })).toBeNull();
  expect(screen.getAllByRole("radio")).toHaveLength(6);

  fireEvent.click(screen.getByRole("button", { name: "Elegir otra fecha para almorzar" }));
  fireEvent.click(await screen.findByText("21"));
  expect(time("14:00").checked).toBe(false);
  expect(screen.getAllByRole("radio")).toHaveLength(12);
});

it("keeps a dinner selection across a lunch closure and submits it", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  mutation.mockResolvedValueOnce({ reservationId: "test" });
  render(createElement(Reserva));
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("WhatsApp"), { target: { value: "1128845383" } });
  fireEvent.click(time("22:00"));
  await pickDay("20");
  expect(time("22:00").checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Confirmar reserva" }));
  await screen.findByText("¡Reserva confirmada!");
  expect(mutation).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ time: "22:00", date: sunday.date }),
  );
});

it("updates when dinner closes and keeps the inquiry link for nearly full services", async () => {
  closures = [];
  const view = render(createElement(Reserva));
  await pickDay("20");
  fireEvent.click(time("19:30"));
  closures = [{ ...sunday, services: ["dinner"] }];
  view.rerender(createElement(Reserva));
  expect(screen.getByText("Cena no disponible por un evento privado")).toBeTruthy();
  expect(screen.queryByRole("radio", { name: "19:30" })).toBeNull();
  expect(time("12:30").disabled).toBe(false);

  closures = [{ ...sunday, reason: "nearly_full" }];
  view.rerender(createElement(Reserva));
  expect(time("19:30").checked).toBe(false);
  expect(screen.getByRole("link", { name: "Escribinos por WhatsApp" }).getAttribute("href"))
    .toContain("almorzar");
});

it("shows one notice for a full-day event and keeps past times disabled on other days", async () => {
  closures = [{ ...sunday, services: ["lunch", "dinner"] }];
  render(createElement(Reserva));
  await pickDay("20");
  expect(screen.getAllByText(/cerrado por un evento privado/)).toHaveLength(1);
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar reserva" }).disabled)
    .toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Elegir otra fecha" }));
  fireEvent.click(await screen.findByText("14"));
  expect(time("12:00").disabled).toBe(true);
  expect(time("12:30").disabled).toBe(false);
});

it("shows the whole vacation when a guest chooses a day in the middle of it", async () => {
  vi.setSystemTime(new Date("2027-01-14T12:00:00-03:00"));
  closures = [{
    date: "2027-01-15", reason: "vacation", services: ["lunch", "dinner"],
    range: { from: "2027-01-11", to: "2027-01-19" },
  }];
  render(createElement(Reserva));
  await pickDay("15");
  expect(screen.getByText("Del lunes 11/01 al martes 19/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  await pickDay("20");
  expect(screen.getAllByRole("radio")).toHaveLength(12);
});

it("waits for January 4 availability and hides both services through the vacation", async () => {
  vi.setSystemTime(new Date("2027-01-01T12:00:00-03:00"));
  closures = undefined;
  const view = render(createElement(Reserva));
  await pickDay("4");
  const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar reserva" });
  expect(screen.getByText("Verificando horarios…")).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(confirm.disabled).toBe(true);
  isError = true;
  view.rerender(createElement(Reserva));
  expect(screen.queryByRole("radio")).toBeNull();
  expect(confirm.disabled).toBe(true);
  expect(screen.getByRole("link", { name: "Consultá por WhatsApp" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  expect(refetch).toHaveBeenCalledOnce();
  isError = false;
  closures = [{
    date: "2027-01-04", reason: "vacation", services: ["lunch", "dinner"],
    range: { from: "2026-12-28", to: "2027-01-05" },
  }];
  view.rerender(createElement(Reserva));
  expect(screen.getByText("Del lunes 28/12 al martes 05/01 el restaurante está cerrado por vacaciones.")).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(confirm.disabled).toBe(true);
  await pickDay("6");
  expect(screen.getAllByRole("radio")).toHaveLength(12);
  expect(confirm.disabled).toBe(false);
});

it("offers a date-specific WhatsApp inquiry when availability stalls and accepts a late result", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00:00-03:00"));
  closures = undefined;
  const view = render(createElement(Reserva));
  fireEvent.click(screen.getByLabelText("Fecha"));
  fireEvent.click(screen.getByText("4"));
  const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar reserva" });
  const inquiry = { name: "Consultá por WhatsApp" };
  act(() => vi.advanceTimersByTime(14_999));
  expect(screen.queryByRole("link", inquiry)).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  const link = screen.getByRole<HTMLAnchorElement>("link", inquiry);
  expect(new URL(link.href).searchParams.get("text")).toContain("lunes 04/01/2027");
  expect(screen.queryByRole("radio")).toBeNull();
  expect(confirm.disabled).toBe(true);

  closures = [];
  view.rerender(createElement(Reserva));
  expect(screen.queryByRole("link", inquiry)).toBeNull();
  expect(screen.getAllByRole("radio")).toHaveLength(12);
  expect(confirm.disabled).toBe(false);
});

it("clears a future selection when it has already started on the new date", async () => {
  render(createElement(Reserva));
  await pickDay("21");
  fireEvent.click(time("12:30"));
  expect(time("12:30").checked).toBe(true);

  vi.setSystemTime(new Date("2026-12-14T12:31:00-03:00"));
  await pickDay("14");
  expect(time("12:30").disabled).toBe(true);
  expect(time("12:30").checked).toBe(false);
  expect(time("13:00").disabled).toBe(false);
});
