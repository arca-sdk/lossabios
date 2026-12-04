import { describe, expect, it } from "vitest";
import {
  closedSlotMessage,
  closureNotice,
  findClosure,
  formatClosureDay,
  formatServices,
  isClosedSlot,
  type BookingClosure,
} from "./booking-closures.ts";

/** Plain text of a notice, with links as `[label](message)`. */
const text = (closure: BookingClosure) =>
  closureNotice(closure)
    .map((s) => (typeof s === "string" ? s : `[${s.label}](${s.whatsappMessage})`))
    .join("");

const sundayLunch: BookingClosure = {
  date: "2026-10-18",
  services: ["lunch"],
  reason: "nearly_full",
};

describe("formatClosureDay", () => {
  it("names the weekday and day/month", () => {
    expect(formatClosureDay("2026-10-18")).toBe("domingo 18/10");
    expect(formatClosureDay("2026-10-10")).toBe("sábado 10/10");
  });
});

describe("formatServices", () => {
  it("says which service is closed, or the whole day", () => {
    expect(formatServices(["lunch"])).toBe("Almuerzo");
    expect(formatServices(["dinner"])).toBe("Cena");
    expect(formatServices(["lunch", "dinner"])).toBe("Todo el día");
  });
});

describe("isClosedSlot", () => {
  it("closes only the slots of the closed services", () => {
    expect(isClosedSlot(sundayLunch, "11:30")).toBe(true);
    expect(isClosedSlot(sundayLunch, "13:30")).toBe(true);
    expect(isClosedSlot(sundayLunch, "19:30")).toBe(false);
    expect(isClosedSlot({ ...sundayLunch, services: ["lunch", "dinner"] }, "21:30")).toBe(true);
    expect(isClosedSlot(undefined, "11:30")).toBe(false);
  });
});

describe("findClosure", () => {
  it("finds the closure of a date, if any", () => {
    expect(findClosure([sundayLunch], "2026-10-18")).toBe(sundayLunch);
    expect(findClosure([sundayLunch], "2026-10-19")).toBeUndefined();
    expect(findClosure(undefined, "2026-10-18")).toBeUndefined();
  });
});

describe("closureNotice", () => {
  it("sends a nearly full service to WhatsApp and the other to the form", () => {
    expect(text(sundayLunch)).toBe(
      "Para el almuerzo del domingo 18/10 ya tenemos el salón casi completo. " +
        "[Escribinos por WhatsApp](¡Hola! Quería consultar si tienen lugar para almorzar el domingo 18/10.)" +
        " y te confirmamos si todavía hay lugar. Para la cena podés reservar acá como siempre.",
    );
    expect(text({ ...sundayLunch, services: ["dinner"] })).toBe(
      "Para la cena del domingo 18/10 ya tenemos el salón casi completo. " +
        "[Escribinos por WhatsApp](¡Hola! Quería consultar si tienen lugar para cenar el domingo 18/10.)" +
        " y te confirmamos si todavía hay lugar. Para el almuerzo podés reservar acá como siempre.",
    );
  });

  it("asks about the whole day when both services are nearly full", () => {
    expect(text({ ...sundayLunch, services: ["lunch", "dinner"] })).toBe(
      "Para el domingo 18/10 ya tenemos el salón casi completo. " +
        "[Escribinos por WhatsApp](¡Hola! Quería consultar si tienen lugar el domingo 18/10.)" +
        " y te confirmamos si todavía hay lugar.",
    );
  });

  it("explains a private event or a closure without a link", () => {
    const wedding: BookingClosure = {
      date: "2026-10-10",
      services: ["lunch"],
      reason: "private_event",
    };
    expect(text(wedding)).toBe(
      "El sábado 10/10 al mediodía el restaurante está cerrado por un evento privado. Podés reservar para la cena.",
    );
    expect(text({ ...wedding, services: ["lunch", "dinner"] })).toBe(
      "El sábado 10/10 el restaurante está cerrado por un evento privado.",
    );
    expect(text({ ...wedding, services: ["dinner"], reason: "closed" })).toBe(
      "El sábado 10/10 a la noche el restaurante está cerrado. Podés reservar para el almuerzo.",
    );
  });

  it("says the restaurant is closed for vacation", () => {
    const vacation: BookingClosure = {
      date: "2026-10-10",
      services: ["lunch", "dinner"],
      reason: "vacation",
    };
    expect(text(vacation)).toBe(
      "El sábado 10/10 el restaurante está cerrado por vacaciones.",
    );
    expect(text({ ...vacation, services: ["dinner"] })).toBe(
      "El sábado 10/10 a la noche el restaurante está cerrado por vacaciones. Podés reservar para el almuerzo.",
    );
  });
});

describe("closedSlotMessage", () => {
  it("points to the open service, or to another date", () => {
    expect(closedSlotMessage(sundayLunch)).toBe(
      "Este horario está casi completo. Consultanos disponibilidad por WhatsApp o elegí un horario para la cena.",
    );
    expect(
      closedSlotMessage({ ...sundayLunch, services: ["lunch", "dinner"], reason: "closed" }),
    ).toBe("Este día el restaurante está cerrado. Elegí otra fecha.");
    expect(
      closedSlotMessage({ ...sundayLunch, services: ["lunch", "dinner"], reason: "vacation" }),
    ).toBe("Este día el restaurante está cerrado por vacaciones. Elegí otra fecha.");
  });
});
