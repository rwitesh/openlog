/** The share of the next item that shows when a row scrolls. */
const PEEK = 0.3;

/**
 * The width for items in a sideways row, close to `preferred` on any screen. Items that all fit
 * fill the row. Otherwise part of the next item shows at the right edge.
 */
export function rowItemWidth({
  rowWidth,
  edgeInset,
  gap,
  count,
  preferred,
}: {
  /** The width between the side insets. */
  rowWidth: number;
  edgeInset: number;
  gap: number;
  count: number;
  preferred: number;
}): number {
  if (rowWidth <= 0) return preferred;
  // A row that scrolls also shows items in the right inset.
  const visibleWidth = rowWidth + edgeInset;
  const whole = Math.max(1, Math.round(visibleWidth / (preferred + gap) - PEEK));
  return Math.floor(
    count <= whole
      ? (rowWidth - gap * (whole - 1)) / whole
      : (visibleWidth - gap * whole) / (whole + PEEK)
  );
}
