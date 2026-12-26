// @vitest-environment jsdom
import { createElement, useState } from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DateInput } from "@/components/date-input";

afterEach(cleanup);

function FormDate() {
  const [value, setValue] = useState("2026-04-30");
  return createElement(DateInput, { required: true, value, onValueChange: setValue });
}

it("keeps an invalid date editable after blur and normalizes the correction", () => {
  const view = render(createElement(FormDate));
  const input = view.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "31/04/2026" } });
  fireEvent.blur(input);
  expect(input.value).toBe("31/04/2026");
  expect(input.validity.customError).toBe(true);

  fireEvent.change(input, { target: { value: "31/5/2026" } });
  fireEvent.blur(input);
  expect(input.value).toBe("31/05/2026");
  expect(input.checkValidity()).toBe(true);
});

it("restores the current day when the filter rejects an invalid date", () => {
  const view = render(createElement(DateInput, {
    value: "2026-04-30",
    onValueChange: () => {},
  }));
  const input = view.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "31/04/2026" } });
  fireEvent.blur(input);
  expect(input.value).toBe("30/04/2026");
  expect(input.checkValidity()).toBe(true);
});

it("opens the calendar on a first tap and writes the selected day", async () => {
  const view = render(createElement(FormDate));
  fireEvent.click(view.getByRole("button", { name: "Elegir fecha" }));
  fireEvent.click(await view.findByText("22", {}, { timeout: 3000 }));
  expect((view.getByRole("textbox") as HTMLInputElement).value).toBe("22/04/2026");
});

it("discards an invalid draft when another record loads", () => {
  const field = (value: string) =>
    createElement(DateInput, { value, required: true, onValueChange: () => {} });
  const view = render(field(""));
  const input = view.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "31/04/2026" } });
  fireEvent.blur(input);
  view.rerender(field("2026-06-01"));
  expect(input.value).toBe("01/06/2026");
  expect(input.checkValidity()).toBe(true);
});
