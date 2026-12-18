import { addDays } from "../../../shared/utils/dates.ts";

// Home stays calm however many plans you add; the Upcoming tab lists them all.
const PREVIEW_DAYS = 7;
const PREVIEW_MAX = 3;

/**
 * The few future entries that Home shows above the present: the soonest ones within the
 * next week, or only the next one when the week is empty. Input and output are newest first.
 */
export function upcomingPreview<T extends { createdAt: number }>(upcoming: T[], now: number): T[] {
  const soonestFirst = [...upcoming].reverse();
  const weekEnd = addDays(now, PREVIEW_DAYS);
  const thisWeek = soonestFirst.filter((entry) => entry.createdAt < weekEnd);
  const shown = thisWeek.length ? thisWeek.slice(0, PREVIEW_MAX) : soonestFirst.slice(0, 1);
  return shown.reverse();
}
