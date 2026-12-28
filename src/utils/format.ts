/** "25.4 MB" from a number of bytes. */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** "1 entry" or "1,204 entries". */
export function formatEntryCount(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "entry" : "entries"}`;
}

/** "1:05" from seconds. */
export function formatDurationSec(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${remainder.toString().padStart(2, "0")}`;
}

/** "1:05" from a millisecond value. */
export function formatDurationMs(ms: number): string {
  return formatDurationSec(Math.floor((ms || 0) / 1000));
}

/** Clamp a ratio between 0 and 1. */
export function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
