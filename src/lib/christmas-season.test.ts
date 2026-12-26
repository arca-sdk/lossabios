import { describe, expect, it } from "vitest";

import { inChristmasSeason, NAVIDAD_INIT_SCRIPT } from "./christmas-season";

/** Runs the head's script at `now` as a browser would, and says what it wrote. */
function run(now: string, name = "data-navidad") {
  const attributes: Record<string, string> = {};
  new Function("document", "Date", NAVIDAD_INIT_SCRIPT)(
    {
      documentElement: {
        setAttribute: (name: string, value: string) => {
          attributes[name] = value;
        },
      },
    },
    { now: () => Date.parse(now) },
  );
  return attributes[name];
}

describe("whether a page shows what is only for Christmas orders", () => {
  it.each([
    ["2026-11-30", false],
    ["2026-12-01", true],
    ["2026-12-24", true],
    ["2026-12-25", true],
    ["2026-12-26", false],
    ["2027-01-01", false],
  ] as const)("decorates and warms the kitchen together on %s", (date, visible) => {
    expect(inChristmasSeason(date)).toBe(visible);
    for (const time of ["00:00:00", "23:59:59"]) {
      expect(run(`${date}T${time}-03:00`, "data-christmas") !== undefined).toBe(visible);
    }
  });

  it("does while orders are taken", () => {
    expect(run("2026-12-04T12:00:00-03:00")).toBe("pedidos");
    expect(run("2026-12-21T23:59:59.999-03:00")).toBe("pedidos");
  });

  it("doesn't once the last day to order is over, in the restaurant's time", () => {
    expect(run("2026-12-22T00:00:00-03:00")).toBeUndefined();
    // Still the 21st in Buenos Aires, the 22nd in UTC.
    expect(run("2026-12-22T02:00:00Z")).toBe("pedidos");
  });
});
