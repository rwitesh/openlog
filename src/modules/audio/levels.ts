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

/** Finds the PCM bytes of a WAV file from its first bytes. */
export function findWavData(header: Uint8Array): { offset: number; size: number } | null {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const tag = (at: number) => String.fromCharCode(...header.subarray(at, at + 4));
  if (header.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;

  let at = 12;
  while (at + 8 <= header.length) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === "data") return { offset: at + 8, size };
    at += 8 + size + (size % 2);
  }
  return null;
}

const WINDOWS_PER_BAR = 16;
const WINDOW_SAMPLES = 512;
/** Loudness (RMS, 0–1) below which a whole recording counts as silent, so noise is not enlarged. */
const SILENCE_RMS = 0.001;

/**
 * Loudness per bar, relative to the loudest bar. Each bar reads at most 16 short windows, so a
 * long recording costs no more than a short one.
 */
export function levelsFromPcm({
  sampleCount,
  barCount,
  read,
}: {
  sampleCount: number;
  barCount: number;
  /** Returns 16-bit samples from `start`. It may return fewer than `length` at the end. */
  read: (start: number, length: number) => Int16Array;
}): number[] {
  const perBar = sampleCount / barCount;
  const windows = Math.min(WINDOWS_PER_BAR, Math.max(1, Math.ceil(perBar / WINDOW_SAMPLES)));
  const stride = perBar / windows;
  const length = Math.max(1, Math.min(WINDOW_SAMPLES, Math.floor(stride)));

  const loudness = Array.from({ length: barCount }, (_, bar) => {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < windows; i++) {
      const samples = read(Math.floor(bar * perBar + i * stride), length);
      for (const sample of samples) sum += (sample / 32768) ** 2;
      count += samples.length;
    }
    return count > 0 ? Math.sqrt(sum / count) : 0;
  });

  const loudest = Math.max(...loudness);
  if (loudest < SILENCE_RMS) return loudness.map(() => 0);
  // The square root keeps quiet speech visible next to loud speech.
  return loudness.map((value) => Math.round(Math.sqrt(value / loudest) * 100) / 100);
}
