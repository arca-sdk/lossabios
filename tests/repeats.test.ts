import { describe, expect, it } from "vitest";
import { groupRepeats, latestSubmission } from "../convex/lib/repeats";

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

describe("latestSubmission", () => {
  it("is the booking itself when it has no repeats", () => {
    type Submission = { _creationTime: number; people: number };
    const booking = {
      _creationTime: 1,
      people: 4,
      repeats: [] as Submission[],
    };
    expect(latestSubmission(booking)).toBe(booking);
  });

  it("is the newest repeat, whatever the order", () => {
    const newest = { _creationTime: 3, people: 8 };
    const booking = {
      _creationTime: 1,
      people: 4,
      repeats: [newest, { _creationTime: 2, people: 6 }],
    };
    expect(latestSubmission(booking)).toBe(newest);
  });
});
