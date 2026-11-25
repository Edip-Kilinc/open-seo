// Fork (report schedules).
type ScheduleTiming = {
  cadence: "weekly" | "monthly";
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number | null;
  /** 1-31; a day past the month's end runs on its last day. */
  dayOfMonth: number | null;
  hourUtc: number;
};

/** The first run time strictly after `after`, as an ISO string. */
export function computeNextRunAt(timing: ScheduleTiming, after: Date): string {
  const year = after.getUTCFullYear();
  const month = after.getUTCMonth();
  if (timing.cadence === "weekly") {
    const shift = ((timing.weekday ?? 1) - after.getUTCDay() + 7) % 7;
    let next = Date.UTC(
      year,
      month,
      after.getUTCDate() + shift,
      timing.hourUtc,
    );
    if (next <= after.getTime()) next += 7 * 86_400_000;
    return new Date(next).toISOString();
  }
  // Date.UTC rolls month 12 into January of the next year.
  const slot = (m: number) => {
    const lastDay = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    const day = Math.min(timing.dayOfMonth ?? 1, lastDay);
    return Date.UTC(year, m, day, timing.hourUtc);
  };
  const next = slot(month) > after.getTime() ? slot(month) : slot(month + 1);
  return new Date(next).toISOString();
}
