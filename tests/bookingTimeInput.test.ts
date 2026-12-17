// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookingTimeInput } from "@/components/booking-time-input";

afterEach(cleanup);

async function openPicker(value: string) {
  const onValueChange = vi.fn();
  render(createElement(BookingTimeInput, {
    id: "time",
    value,
    onValueChange,
    onBlur: () => {},
  }));
  const trigger = screen.getByRole("button");
  fireEvent.click(trigger);
  const custom = await screen.findByLabelText<HTMLInputElement>("Otro horario");
  return { trigger, custom, onValueChange };
}

it("shows both services and applies a preset in one click", async () => {
  const { trigger, custom, onValueChange } = await openPicker("12:30");
  expect(custom.value).toBe("");
  expect(screen.getByRole("button", { name: "12:30", pressed: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "19:30" }));
  expect(onValueChange).toHaveBeenCalledWith("19:30");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it("keeps a custom booking time until a valid replacement is confirmed", async () => {
  const { custom, onValueChange } = await openPicker("17:15");
  expect(custom.value).toBe("17:15");
  fireEvent.change(custom, { target: { value: "24:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Usar hora" }));
  expect(screen.getByRole("alert").textContent).toContain("Ingresá una hora válida");
  expect(onValueChange).not.toHaveBeenCalled();

  fireEvent.change(custom, { target: { value: "1415" } });
  // Enter may confirm an IME candidate before it confirms the time.
  expect(fireEvent.keyDown(custom, { key: "Enter", isComposing: true })).toBe(true);
  expect(fireEvent.keyDown(custom, { key: "Enter", keyCode: 229 })).toBe(true);
  expect(onValueChange).not.toHaveBeenCalled();
  fireEvent.keyDown(custom, { key: "Enter" });
  expect(onValueChange).toHaveBeenCalledWith("14:15");
});
