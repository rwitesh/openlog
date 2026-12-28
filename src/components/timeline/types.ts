import type { Entry } from "@/types/entry";

export interface TimelineItem {
  entry: Entry;
  dayTs: number;
  showDate: boolean;
  showMonth: boolean;
  monthLabel?: string;
  isLast: boolean;
}
