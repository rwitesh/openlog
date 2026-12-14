/** The editor's character limit. */
export const MAX_ENTRY_LENGTH = 2000;

export interface TextSelection {
  start: number;
  end: number;
}

/**
 * Puts `spoken` in place of the selection, or at the end when there is none, with a space on
 * each side where the words would otherwise touch. Text past `maxLength` is cut off.
 * Returns the new text and the caret position after the inserted words.
 */
export function insertAtSelection(
  text: string,
  spoken: string,
  selection: TextSelection | null,
  maxLength = MAX_ENTRY_LENGTH
): { text: string; caret: number } {
  const start = Math.min(Math.max(selection?.start ?? text.length, 0), text.length);
  const end = Math.min(Math.max(selection?.end ?? start, start), text.length);
  const before = text.slice(0, start);
  const after = text.slice(end);
  const words = spoken.trim();
  if (!words) return { text, caret: start };

  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after && !/^[\s.,!?;:)]/.test(after) ? " " : "";
  const room = maxLength - before.length - after.length - lead.length - trail.length;
  if (room <= 0) return { text, caret: start };

  const inserted = `${lead}${words.slice(0, room)}${trail}`;
  return {
    text: `${before}${inserted}${after}`,
    caret: before.length + inserted.length - trail.length,
  };
}
