/** Normalize a dB metering value (typically -160…0) to 0–1. */
export function meteringToLevel(metering?: number): number {
  if (metering === undefined || !Number.isFinite(metering)) return 0.15;
  const normalized = (metering + 60) / 60;
  return Math.min(1, Math.max(0.12, normalized));
}

/**
 * Fits levels to `count` bars. A bar shows the loudest of its levels, so a short sound stays
 * visible. Without levels, every bar gets the same low height.
 */
export function resampleLevels(levels: readonly number[], count: number): number[] {
  if (!levels.length) return Array.from({ length: count }, () => 0.15);
  const step = Math.max(1, levels.length / count);
  return Array.from({ length: count }, (_, i) => {
    const start = Math.min(levels.length - 1, Math.floor(i * step));
    return Math.max(...levels.slice(start, Math.max(start + 1, Math.floor((i + 1) * step))));
  });
}

/** Amplitude (0–1) below which a whole recording counts as silent, so noise is not enlarged. */
const SILENCE = 0.003;

/**
 * Loudness per bar (0–1), relative to the loudest bar. `metering` holds the dB value of each
 * moment of a recording. A moment that was not measured can be missing from the array.
 */
export function levelsFromMetering(metering: readonly number[], barCount: number): number[] {
  const perBar = metering.length / barCount;
  let previous = 0;
  const loudness = Array.from({ length: barCount }, (_, bar) => {
    const start = Math.floor(bar * perBar);
    const end = Math.max(start + 1, Math.floor((bar + 1) * perBar));
    let sum = 0;
    let count = 0;
    for (let i = start; i < end; i++) {
      if (metering[i] === undefined) continue;
      sum += 10 ** (metering[i] / 20);
      count += 1;
    }
    if (count > 0) previous = sum / count;
    return previous;
  });

  const loudest = Math.max(...loudness);
  if (loudest < SILENCE) return loudness.map(() => 0);
  // The square root keeps quiet speech visible next to loud speech.
  return loudness.map((value) => Math.sqrt(value / loudest));
}

/** Identifies OpenLog's levels in an MP4 `uuid` box. Never change it: saved recordings use it. */
const LEVELS_ID = [
  0x6f, 0x70, 0x65, 0x6e, 0x6c, 0x6f, 0x67, 0x2d, 0x6c, 0x65, 0x76, 0x65, 0x6c, 0x73, 0x2d, 0x31,
];
const HEADER_BYTES = 8 + LEVELS_ID.length;

/** The size of the box that holds `barCount` levels. */
export function levelsBoxBytes(barCount: number): number {
  return HEADER_BYTES + barCount;
}

/** Packs levels in an MP4 `uuid` box, one byte each. Audio players skip a box they do not know. */
export function encodeLevelsBox(levels: readonly number[]): Uint8Array {
  const box = new Uint8Array(levelsBoxBytes(levels.length));
  new DataView(box.buffer).setUint32(0, box.length);
  box.set([0x75, 0x75, 0x69, 0x64], 4); // "uuid"
  box.set(LEVELS_ID, 8);
  box.set(
    levels.map((level) => Math.round(level * 255)),
    HEADER_BYTES
  );
  return box;
}

/** Reads the levels from a box, or returns null when the bytes are something else. */
export function decodeLevelsBox(box: Uint8Array): number[] | null {
  const header = encodeLevelsBox(Array.from({ length: box.length - HEADER_BYTES }, () => 0));
  if (!header.subarray(0, HEADER_BYTES).every((byte, i) => byte === box[i])) return null;
  return Array.from(box.subarray(HEADER_BYTES), (byte) => byte / 255);
}
