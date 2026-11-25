import { describe, expect, it } from "vitest";
import { computeNextRunAt } from "./nextRunAt";

const monthly = (dayOfMonth: number) => ({
  cadence: "monthly" as const,
  weekday: null,
  dayOfMonth,
  hourUtc: 6,
});

describe("computeNextRunAt", () => {
  it("runs a day-31 schedule on the last day of shorter months", () => {
    const after = new Date("2026-01-31T06:00:00.000Z"); // the January run itself
    expect(computeNextRunAt(monthly(31), after)).toBe(
      "2026-02-28T06:00:00.000Z",
    );
    expect(
      computeNextRunAt(monthly(31), new Date("2028-02-01T00:00:00.000Z")),
    ).toBe("2028-02-29T06:00:00.000Z");
    expect(
      computeNextRunAt(monthly(31), new Date("2026-04-30T06:00:00.000Z")),
    ).toBe("2026-05-31T06:00:00.000Z");
  });

  it("rolls a monthly run on the 1st over the year end", () => {
    expect(
      computeNextRunAt(monthly(1), new Date("2026-12-01T07:00:00.000Z")),
    ).toBe("2027-01-01T06:00:00.000Z");
    expect(
      computeNextRunAt(monthly(1), new Date("2026-11-25T10:00:00.000Z")),
    ).toBe("2026-12-01T06:00:00.000Z");
  });

  it("picks the next weekday, a week out when today's hour has passed", () => {
    const weekly = {
      cadence: "weekly" as const,
      weekday: 3,
      dayOfMonth: null,
      hourUtc: 6,
    };
    // 2026-11-25 is a Wednesday.
    expect(computeNextRunAt(weekly, new Date("2026-11-25T05:00:00.000Z"))).toBe(
      "2026-11-25T06:00:00.000Z",
    );
    expect(computeNextRunAt(weekly, new Date("2026-11-25T06:00:00.000Z"))).toBe(
      "2026-12-02T06:00:00.000Z",
    );
  });
});
