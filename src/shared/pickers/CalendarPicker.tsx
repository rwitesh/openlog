import { useEffect, useState } from "react";
import { getEntryDaysForMonth } from "@/services/db/entries";
import { Sheet } from "@/shared/components/Sheet";
import { startOfMonth } from "@/shared/utils/dates";
import { reportError } from "@/shared/utils/devLog";
import { MonthCalendar } from "./MonthCalendar";

interface CalendarPickerProps {
  visible: boolean;
  selectedDate: number;
  onSelectDate: (ts: number) => void;
  onClose: () => void;
}

/** Pick one date in a sheet. A tap selects the day and closes the sheet. */
export function CalendarPicker({
  visible,
  selectedDate,
  onSelectDate,
  onClose,
}: CalendarPickerProps) {
  const [viewMonth, setViewMonth] = useState(() => startOfMonth(selectedDate));
  const [entryDays, setEntryDays] = useState<Set<number>>(new Set());

  // Each opening starts on the selected date's month.
  useEffect(() => {
    if (visible) setViewMonth(startOfMonth(selectedDate));
  }, [visible, selectedDate]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    getEntryDaysForMonth(viewMonth)
      .then((days) => {
        if (active) setEntryDays(days);
      })
      .catch((error) => reportError("calendar:entryDays", error));
    return () => {
      active = false;
    };
  }, [visible, viewMonth]);

  return (
    <Sheet visible={visible} onClose={onClose} placement="center" animationType="fade">
      <MonthCalendar
        viewMonth={viewMonth}
        onChangeMonth={setViewMonth}
        selectedDate={selectedDate}
        onSelectDate={(dayTs) => {
          onSelectDate(dayTs);
          onClose();
        }}
        entryDays={entryDays}
      />
    </Sheet>
  );
}
