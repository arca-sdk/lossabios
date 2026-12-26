import { describe, expect, it } from "vitest";
import { MAX_BOOKINGS_PER_DAY_LIST, MAX_UPCOMING_CLOSURES } from "../../convex/lib/upcoming";
import {
  dayFromUpcoming,
  groupByDate,
  serviceHoursWarning,
  serviceOf,
  serviceTotals,
  upcomingDays,
} from "./admin-bookings";

describe("dayFromUpcoming", () => {
  const today = "2026-12-25";
  const next = "2026-12-26";
  const row = { date: today, repeats: [] };
  const list = { bookings: [row], missingFrom: null };
  const closure = { date: next, reason: "private_event" };

  it("distinguishes a complete empty day from one outside either list", () => {
    expect(dayFromUpcoming(next, today, list, [closure])).toEqual({
      data: { bookings: [], truncated: false }, closure,
    });
    expect(dayFromUpcoming(today, today, list, [])).toEqual({
      data: { bookings: [row], truncated: false }, closure: null,
    });
    expect(dayFromUpcoming(today, next, list, [])).toBeUndefined();
    expect(dayFromUpcoming(next, today, { ...list, missingFrom: next }, [])).toBeUndefined();
    expect(dayFromUpcoming(next, today, list, undefined)).toBeUndefined();
    expect(dayFromUpcoming(next, today, undefined, [closure])).toBeUndefined();
  });

  it("respects the raw submission limit and the last known closure date", () => {
    const repeats = Array.from({ length: MAX_BOOKINGS_PER_DAY_LIST }, () => ({}));
    const crowded = { ...list, bookings: [{ ...row, repeats }] };
    expect(dayFromUpcoming(today, today, crowded, [])).toBeUndefined();
    repeats.pop();
    expect(dayFromUpcoming(today, today, crowded, [])?.data.bookings).toEqual(crowded.bookings);
    const full = Array.from({ length: MAX_UPCOMING_CLOSURES }, () => closure);
    expect(dayFromUpcoming(next, today, list, full)?.closure).toBe(closure);
    expect(dayFromUpcoming("2026-12-27", today, list, full)).toBeUndefined();
  });
});

function booking(
  time: string,
  people: number,
  extra: Partial<{
    status: "confirmed" | "cancelled";
    repeats: Array<{ _creationTime: number; people: number }>;
  }> = {},
) {
  return {
    _creationTime: 1,
    time,
    people,
    status: "confirmed" as const,
    repeats: [],
    ...extra,
  };
}

describe("serviceHoursWarning", () => {
  it.each(["11:30", "14:55", "15:00", "19:30", "22:45", "23:00", "23:01", "23:59"])(
    "leaves %s unmarked during service or after dinner",
    (time) => expect(serviceHoursWarning(time)).toBeUndefined(),
  );

  it.each(["00:00", "11:29", "15:01", "19:29"])(
    "flags %s as an early arrival",
    (time) => expect(serviceHoursWarning(time)).toBe("Llegan antes de abrir"),
  );
});

describe("serviceOf", () => {
  it("groups custom times on either side of 17:00", () => {
    expect(serviceOf("12:15")).toBe("lunch");
    expect(serviceOf("16:59")).toBe("lunch");
    expect(serviceOf("17:00")).toBe("dinner");
    expect(serviceOf("23:59")).toBe("dinner");
  });

  it("puts lunch slots in lunch and the rest in dinner", () => {
    expect(serviceOf("11:30")).toBe("lunch");
    expect(serviceOf("13:30")).toBe("lunch");
    expect(serviceOf("19:30")).toBe("dinner");
    expect(serviceOf("21:30")).toBe("dinner");
  });
});

describe("serviceTotals", () => {
  it("counts the confirmed bookings of the service and their people", () => {
    const bookings = [
      booking("12:00", 4),
      booking("13:00", 6),
      booking("21:00", 10),
    ];
    expect(serviceTotals(bookings, "lunch")).toEqual({
      bookings: 2,
      people: 10,
      cancelled: 0,
    });
    expect(serviceTotals(bookings, "dinner")).toEqual({
      bookings: 1,
      people: 10,
      cancelled: 0,
    });
  });

  it("leaves cancelled bookings out of the counts, and counts them apart", () => {
    const bookings = [
      booking("12:00", 4),
      booking("12:30", 8, { status: "cancelled" }),
      booking("21:00", 6, { status: "cancelled" }),
    ];
    expect(serviceTotals(bookings, "lunch")).toEqual({
      bookings: 1,
      people: 4,
      cancelled: 1,
    });
  });

  it("counts the people of the latest submission", () => {
    const bookings = [
      booking("21:00", 4, { repeats: [{ _creationTime: 2, people: 6 }] }),
    ];
    expect(serviceTotals(bookings, "dinner")).toEqual({
      bookings: 1,
      people: 6,
      cancelled: 0,
    });
  });

  it("is zero for a service with no bookings", () => {
    expect(serviceTotals([booking("12:00", 4)], "dinner")).toEqual({
      bookings: 0,
      people: 0,
      cancelled: 0,
    });
  });
});

describe("groupByDate", () => {
  it("splits bookings by date, keeping their order", () => {
    const rows = [
      { _id: "a", date: "2026-10-24" },
      { _id: "b", date: "2026-10-24" },
      { _id: "c", date: "2026-10-25" },
    ];
    expect(groupByDate(rows)).toEqual([
      { date: "2026-10-24", bookings: [rows[0], rows[1]] },
      { date: "2026-10-25", bookings: [rows[2]] },
    ]);
  });

  it("keeps one group per date even when the dates are interleaved", () => {
    const rows = [
      { _id: "a", date: "2026-10-24" },
      { _id: "b", date: "2026-10-25" },
      { _id: "c", date: "2026-10-24" },
    ];
    expect(groupByDate(rows).map((day) => day.bookings.length)).toEqual([2, 1]);
  });

  it("is empty for no bookings", () => {
    expect(groupByDate([])).toEqual([]);
  });
});

describe("upcomingDays", () => {
  const event = (date: string) => ({
    date,
    services: ["lunch" as const],
    reason: "private_event" as const,
  });

  it("puts each private event on its day, adding the days without bookings", () => {
    const rows = [
      { _id: "a", date: "2026-12-18" },
      { _id: "b", date: "2026-12-20" },
    ];
    const closures = [event("2026-12-19"), event("2026-12-20")];
    expect(upcomingDays(rows, closures)).toEqual([
      { date: "2026-12-18", bookings: [rows[0]] },
      { date: "2026-12-19", bookings: [], event: closures[0] },
      { date: "2026-12-20", bookings: [rows[1]], event: closures[1] },
    ]);
  });

  it("leaves out the other closures", () => {
    const closures = [
      { ...event("2026-12-19"), reason: "nearly_full" as const },
      { ...event("2026-12-20"), reason: "closed" as const },
    ];
    expect(upcomingDays([{ date: "2026-12-20" }], closures)).toEqual([
      { date: "2026-12-20", bookings: [{ date: "2026-12-20" }] },
    ]);
  });

  it("leaves out the events from the first day whose bookings are missing", () => {
    const closures = [event("2026-12-19"), event("2026-12-20")];
    expect(upcomingDays([], closures, "2026-12-20")).toEqual([
      { date: "2026-12-19", bookings: [], event: closures[0] },
    ]);
  });
});
