import { describe, expect, it } from "vitest";
import { groupRepeats } from "../convex/lib/repeats";

describe("groupRepeats", () => {
  it("nests repeats under the booking they repeat, keeping the order", () => {
    const rows = [
      { _id: "a", time: "12:00" },
      { _id: "b", time: "13:00" },
      { _id: "a2", time: "12:00", duplicateOf: "a" },
      { _id: "a3", time: "12:00", duplicateOf: "a" },
    ];
    expect(groupRepeats(rows)).toEqual([
      { _id: "a", time: "12:00", repeats: [rows[2], rows[3]] },
      { _id: "b", time: "13:00", repeats: [] },
    ]);
  });

  it("shows a repeat on its own when its original isn't listed", () => {
    const rows = [{ _id: "x", duplicateOf: "gone" }];
    expect(groupRepeats(rows)).toEqual([
      { _id: "x", duplicateOf: "gone", repeats: [] },
    ]);
  });
});
