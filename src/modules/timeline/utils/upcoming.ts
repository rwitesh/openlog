import { addDays, startOfDay } from "../../../shared/utils/dates.ts";

/** The entries from tomorrow through the next `days` days. Today does not count. Order is kept. */
export function upcomingWithin<T extends { createdAt: number }>({
  upcoming,
  now,
  days,
}: {
  upcoming: T[];
  now: number;
  days: number;
}): T[] {
  const end = addDays(startOfDay(now), days + 1);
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
