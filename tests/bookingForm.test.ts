// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookingDialog } from "@/components/booking-form";
import { addDays, restaurantNow, weekdayOf } from "../convex/lib/reservationRules";

const save = vi.fn();
vi.mock("@convex-dev/react-query", () => ({ useConvexMutation: () => save }));
const { context } = vi.hoisted(() => ({ context: { isPrimary: true, whatsappReady: true } }));
vi.mock("@tanstack/react-router", () => ({ useRouteContext: () => context }));
vi.mock("@clerk/tanstack-react-start", () => ({ useOrganization: () => ({}) }));

afterEach(() => {
  cleanup();
  save.mockReset();
  context.whatsappReady = true;
});

function openBooking() {
  const tomorrow = addDays(restaurantNow().date, 1);
  const defaultDate = weekdayOf(tomorrow) === 2 ? addDays(tomorrow, 1) : tomorrow;
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(BookingDialog, {
        open: true,
        defaultDate,
        onAdded: vi.fn(),
        onClose: vi.fn(),
        onClosed: vi.fn(),
      }),
    ),
  );
  return screen.getByLabelText<HTMLInputElement>("WhatsApp (opcional)");
}

it("hides confirmation even with a number when the restaurant has no WhatsApp integration", () => {
  context.whatsappReady = false;
  const phone = openBooking();
  fireEvent.change(phone, { target: { value: "11 2884-5383" } });
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("only offers confirmation with a number and resets the opt-in when cleared", () => {
  const phone = openBooking();
  expect(phone.required).toBe(false);
  expect(screen.queryByText(/Mandarle la confirmación/)).toBeNull();

  fireEvent.change(phone, { target: { value: "11 2884-5383" } });
  const checkbox = screen.getByRole("checkbox");
  expect(checkbox.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(checkbox);
  expect(checkbox.getAttribute("aria-checked")).toBe("true");

  fireEvent.change(phone, { target: { value: "   " } });
  expect(screen.queryByText(/Mandarle la confirmación/)).toBeNull();
  fireEvent.change(phone, { target: { value: "11 2884-5384" } });
  expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("false");
});

it.each([
  { phone: "", sendConfirmation: false },
  { phone: "11 2884-5383", sendConfirmation: false },
  { phone: "11 2884-5383", sendConfirmation: true },
])("saves a booking with phone '$phone' and confirmation $sendConfirmation", async ({
  phone,
  sendConfirmation,
}) => {
  const input = openBooking();
  if (phone) fireEvent.change(input, { target: { value: phone } });
  if (sendConfirmation) fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("Personas"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Elegí la hora" }));
  fireEvent.click(await screen.findByRole("button", { name: "12:30" }));
  fireEvent.click(screen.getByRole("button", { name: "Agregar reserva" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Ana", phone, sendConfirmation }),
    ),
  );
});
