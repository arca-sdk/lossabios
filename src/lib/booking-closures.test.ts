import { describe, expect, it } from "vitest";
import {
  MAX_CLOSURE_DAYS,
  closableDays,
  closedSlotMessage,
  closureForEdit,
  closureNotice,
  daysInSpan,
  findClosure,
  formatClosureDay,
  formatClosureDays,
  formatServices,
  groupClosures,
  isClosedSlot,
  sharedClosure,
  type BookingClosure,
  type StaffClosure,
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
  it("includes both endpoints for partial closures and keeps WhatsApp inquiries specific to the selected day", () => {
    const lunch = {
      ...sundayLunch, date: "2027-01-15", range: { from: "2027-01-11", to: "2027-01-19" },
    };
    expect(text({ ...lunch, reason: "private_event" })).toBe(
      "Del lunes 11/01 al martes 19/01 no ofrecemos almuerzo por un evento privado. " +
        "Podés reservar para la cena los días de atención.",
    );
    expect(text(lunch)).toContain("Del lunes 11/01 al martes 19/01 ya tenemos el salón casi completo para el almuerzo.");
    expect(text(lunch)).toContain("para almorzar el viernes 15/01.");
  });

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
      "Almuerzo no disponible por un evento privado",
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

// December 2026: Tuesdays (closed anyway) are the 1st, 8th, 15th, 22nd and
// 29th.
const vacation = (date: string, note?: string): StaffClosure => ({
  date,
  services: ["lunch", "dinner"],
  reason: "vacation",
  note,
});

describe("formatClosureDays", () => {
  it("names one day, or the first and last of several", () => {
    expect(formatClosureDays("2026-12-24", "2026-12-24")).toBe("jueves 24/12");
    expect(formatClosureDays("2026-12-24", "2027-01-03")).toBe(
      "jueves 24/12 al domingo 03/01",
    );
  });
});

describe("daysInSpan", () => {
  it("counts both ends, across months and years", () => {
    expect(daysInSpan("2026-12-24", "2026-12-24")).toBe(1);
    expect(daysInSpan("2026-12-24", "2027-01-03")).toBe(11);
    expect(daysInSpan("2027-02-27", "2027-03-01")).toBe(3);
  });
});

describe("closableDays", () => {
  it("skips a regularly closed Tuesday inside the range", () => {
    expect(closableDays("2026-12-21", "2026-12-27")).toEqual([
      "2026-12-21",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
    ]);
  });

  it("crosses into the next year", () => {
    expect(closableDays("2026-12-30", "2027-01-02")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });

  it("keeps an explicitly selected Tuesday as either endpoint or a single day", () => {
    expect(closableDays("2026-12-24", "2026-12-24")).toEqual(["2026-12-24"]);
    expect(closableDays("2026-12-22", "2026-12-22")).toEqual(["2026-12-22"]);
    expect(closableDays("2026-12-21", "2026-12-22")).toEqual(["2026-12-21", "2026-12-22"]);
    expect(closableDays("2026-12-22", "2026-12-23")).toEqual(["2026-12-22", "2026-12-23"]);
  });
});

describe("sharedClosure", () => {
  const from = "2026-12-21";
  const to = "2026-12-23";

  it("is the closure every day has", () => {
    const closures = [vacation("2026-12-21"), vacation("2026-12-23")];
    expect(sharedClosure(from, to, closures)).toBe(closures[0]);
    expect(sharedClosure(from, to, closures, false)).toBeUndefined();
    expect(sharedClosure(from, "2026-12-22", closures)).toBeUndefined();
  });

  it("is none when a day has no closure, or another one", () => {
    expect(sharedClosure(from, to, [vacation("2026-12-21")])).toBeUndefined();
    expect(
      sharedClosure(from, to, [
        vacation("2026-12-21"),
        { ...vacation("2026-12-23"), services: ["dinner"] },
      ]),
    ).toBeUndefined();
    expect(
      sharedClosure(from, to, [
        vacation("2026-12-21"),
        vacation("2026-12-23", "Arreglos en la cocina"),
      ]),
    ).toBeUndefined();
  });

  it("ignores the order of the services and an empty note", () => {
    expect(
      sharedClosure(from, to, [
        { ...vacation("2026-12-21"), services: ["dinner", "lunch"] },
        vacation("2026-12-23", ""),
      ]),
    ).toBeDefined();
  });
});

describe("closureForEdit", () => {
  const monday = { ...vacation("2026-12-28", "Interno"), noticeId: "one" };
  const tuesday = "2026-12-29";
  const wednesday = { ...monday, date: "2026-12-30" };

  it("only fills a lone Tuesday from matching neighbours at Los Sabios", () => {
    expect(closureForEdit(tuesday, tuesday, [monday, wednesday])).toEqual({
      closure: monday, extendsRange: false,
    });
    expect(closureForEdit(tuesday, tuesday, [monday])).toBeUndefined();
    expect(closureForEdit(tuesday, tuesday, [monday, { ...wednesday, noticeId: "two" }])).toBeUndefined();
    expect(closureForEdit(tuesday, tuesday, [monday, wednesday], false)).toBeUndefined();
  });

  it("distinguishes an extension at either end from an edit within the original dates", () => {
    expect(closureForEdit(monday.date, tuesday, [monday])).toEqual({ closure: monday, extendsRange: true });
    expect(closureForEdit(tuesday, wednesday.date, [wednesday])).toEqual({ closure: wednesday, extendsRange: true });
    expect(closureForEdit(tuesday, wednesday.date, [monday, wednesday])).toEqual({
      closure: wednesday, extendsRange: false,
    });
    expect(closureForEdit(monday.date, tuesday, [monday, vacation(tuesday)])).toBeUndefined();
    expect(closureForEdit(monday.date, tuesday, [monday], false)).toBeUndefined();
  });
});

describe("groupClosures", () => {
  const dates = (runs: StaffClosure[][]) =>
    runs.map((run) => run.map((c) => c.date));

  it("joins the same closure on consecutive days, over a Tuesday", () => {
    expect(
      dates(
        groupClosures([
          vacation("2026-12-20"),
          vacation("2026-12-21"),
          vacation("2026-12-23"),
          vacation("2026-12-24"),
        ]),
      ),
    ).toEqual([["2026-12-20", "2026-12-21", "2026-12-23", "2026-12-24"]]);
  });

  it("joins an explicit Tuesday to its neighbors and respects other restaurants' schedules", () => {
    const days = ["2027-01-04", "2027-01-05", "2027-01-06"].map((date) => vacation(date));
    expect(groupClosures(days)).toEqual([days]);
    expect(groupClosures([days[0], days[2]], false)).toEqual([[days[0]], [days[2]]]);
  });

  it("splits on a day without the closure, or with another one", () => {
    expect(
      dates(
        groupClosures([
          vacation("2026-12-23"),
          vacation("2026-12-25"),
          vacation("2026-12-26"),
          { ...vacation("2026-12-27"), reason: "closed" },
          vacation("2026-12-28", "Vuelve Juan"),
        ]),
      ),
    ).toEqual([
      ["2026-12-23"],
      ["2026-12-25", "2026-12-26"],
      ["2026-12-27"],
      ["2026-12-28"],
    ]);
  });

  it("ends a run before it spans more days than one save can edit", () => {
    // Two saves back to back: January to March 2027, then April 1st and 2nd.
    const runs = groupClosures(
      closableDays("2027-01-01", "2027-04-02").map((date) => vacation(date)),
    );
    expect(runs.map((run) => [run[0].date, run[run.length - 1].date])).toEqual([
      ["2027-01-01", "2027-03-31"],
      ["2027-04-01", "2027-04-02"],
    ]);
    expect(daysInSpan("2027-01-01", "2027-03-31")).toBe(MAX_CLOSURE_DAYS);
  });
});
