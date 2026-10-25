import { describe, expect, it } from "vitest";
import {
  missingConfirmationMessage,
  typedBookingMessage,
} from "./booking-messages";

describe("typedBookingMessage", () => {
  const booking = {
    name: "  María   Pérez ",
    date: "2026-10-31",
    time: "21:00",
    people: "4",
    notes: "",
  };

  it("repeats what the customer typed, then the problem", () => {
    expect(
      typedBookingMessage(
        booking,
        "La página no me dejó completar la reserva.",
      ),
    ).toBe(
      "¡Hola! Quería reservar a nombre de María Pérez para el sábado 31/10/2026 a las 21:00 hs, 4 personas. La página no me dejó completar la reserva.",
    );
  });

  it("adds the notes on one line", () => {
    expect(
      typedBookingMessage(
        { ...booking, notes: "Es un cumpleaños\nUna silla para bebé" },
        "La página no respondía.",
      ),
    ).toBe(
      "¡Hola! Quería reservar a nombre de María Pérez para el sábado 31/10/2026 a las 21:00 hs, 4 personas. Notas: Es un cumpleaños Una silla para bebé. La página no respondía.",
    );
  });

  it("only says what happened when there is nothing to book", () => {
    expect(
      typedBookingMessage(
        { ...booking, time: "" },
        "La página no me dejó completar la reserva.",
      ),
    ).toBe(
      "¡Hola! Quería hacer una reserva. La página no me dejó completar la reserva.",
    );
  });
});

describe("missingConfirmationMessage", () => {
  it("spaces the name the way the booking saved it", () => {
    expect(
      missingConfirmationMessage(" María   Pérez ", "sábado 31/10/2026"),
    ).toBe(
      "¡Hola! Hice una reserva a nombre de María Pérez para el sábado 31/10/2026. No me llegó la confirmación por WhatsApp.",
    );
  });

  it("names the booking", () => {
    expect(
      missingConfirmationMessage(
        "María",
        "sábado 31/10/2026 a las 21:00 hs, 4 personas",
      ),
    ).toBe(
      "¡Hola! Hice una reserva a nombre de María para el sábado 31/10/2026 a las 21:00 hs, 4 personas. No me llegó la confirmación por WhatsApp.",
    );
  });
});
