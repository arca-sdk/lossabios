// @vitest-environment jsdom
import { ConvexError } from "convex/values";
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ChristmasOrderNotes } from "@/components/christmas-order-notes";
import type { Id } from "../convex/_generated/dataModel";

const setNotes = vi.hoisted(() => vi.fn());
vi.mock("@convex-dev/react-query", () => ({ useConvexMutation: () => setNotes }));

afterEach(() => {
  cleanup();
  setNotes.mockReset();
});

const id = "order" as Id<"christmasOrders">;

function renderNotes(notes?: string) {
  render(createElement(QueryClientProvider, {
    client: new QueryClient(),
    children: createElement(ChristmasOrderNotes, { id, notes }),
  }));
  fireEvent.click(screen.getByRole("button", { name: notes ? "Editar notas" : "Agregar notas" }));
  return screen.getByRole("textbox") as HTMLTextAreaElement;
}

it.each([
  [undefined, "Retira Ana"],
  ["Retira Ana", "Retira Ana\na las 11"],
  ["Retira Ana", ""],
])("saves a change from %s to %s", async (previous, notes) => {
  const input = renderNotes(previous);
  expect(input.value).toBe(previous ?? "");
  fireEvent.change(input, { target: { value: notes } });
  fireEvent.click(screen.getByText("Guardar notas"));
  await screen.findByRole("button", { name: previous ? "Editar notas" : "Agregar notas" });
  expect(setNotes.mock.calls[0][0]).toEqual({ id, notes });
});

it("keeps a failed draft for retry and discards it on cancel", async () => {
  setNotes.mockRejectedValueOnce(new Error("offline"));
  const input = renderNotes("Original");
  fireEvent.change(input, { target: { value: "Cambio" } });
  fireEvent.click(screen.getByText("Guardar notas"));
  await screen.findByRole("alert");
  expect(input.value).toBe("Cambio");
  fireEvent.click(screen.getByText("Cancelar"));
  fireEvent.click(screen.getByText("Editar notas"));
  expect(screen.getByDisplayValue("Original")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(setNotes).toHaveBeenCalledTimes(1);
});

it("links validation feedback to the notes until the draft changes", async () => {
  setNotes.mockRejectedValueOnce(new ConvexError({ field: "notes", message: "Revisá las notas" }));
  const input = renderNotes("Original");
  fireEvent.click(screen.getByText("Guardar notas"));
  const alert = await screen.findByRole("alert");
  expect(input.getAttribute("aria-describedby")).toBe(alert.id);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(input, { target: { value: "Corrección" } });
  expect(input.value).toBe("Corrección");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(input.hasAttribute("aria-describedby")).toBe(false);
  expect(input.getAttribute("aria-invalid")).toBe("false");
});
