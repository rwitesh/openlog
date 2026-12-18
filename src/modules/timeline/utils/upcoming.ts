import { addDays } from "../../../shared/utils/dates.ts";

/** The future entries that fall before the end of the next `days` days. Order is kept. */
export function upcomingWithin<T extends { createdAt: number }>({
  upcoming,
  now,
  days,
}: {
  upcoming: T[];
  now: number;
  days: number;
}): T[] {
  const end = addDays(now, days);
  return upcoming.filter((entry) => entry.createdAt < end);
}

/** One line that names an entry: its first line of text, or the kind of content it holds. */
export function entrySummary(entry: {
  text?: string;
  images: unknown[];
  audios: unknown[];
  attachments: unknown[];
}): string {
  const firstLine = entry.text
    ?.split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  if (firstLine) return firstLine;
  if (entry.images.length) return "Photo";
  if (entry.audios.length) return "Recording";
  if (entry.attachments.length) return "File";
  return "Entry";
}
