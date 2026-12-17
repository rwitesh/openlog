export interface SampleRange {
  start: number;
  end: number;
}

const FRAME_SECONDS = 0.1;
/** A cut is searched for in the last part of each segment, so segments stay long. */
const SEARCH_FRACTION = 0.4;
/** Peak amplitude below which a segment holds no speech. Whisper invents text for silence. */
const SILENCE_PEAK = 0.003;

function frameEnergy(samples: ArrayLike<number>, start: number, end: number): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += samples[i] * samples[i];
  return sum / Math.max(1, end - start);
}

function isSilent(samples: ArrayLike<number>, { start, end }: SampleRange): boolean {
  for (let i = start; i < end; i++) {
    if (Math.abs(samples[i]) >= SILENCE_PEAK) return false;
  }
  return true;
}

/**
 * Splits audio into ranges of at most `maxSeconds`. Each cut goes at the quietest frame near the
 * end of the range, so a cut seldom falls inside a word. Silent ranges are dropped.
 */
export function splitAtPauses({
  samples,
  sampleRate,
  maxSeconds,
}: {
  samples: ArrayLike<number>;
  sampleRate: number;
  maxSeconds: number;
}): SampleRange[] {
  const total = samples.length;
  const maxLength = Math.floor(maxSeconds * sampleRate);
  const frame = Math.max(1, Math.floor(FRAME_SECONDS * sampleRate));
  const ranges: SampleRange[] = [];

  let start = 0;
  while (start < total) {
    let end = Math.min(total, start + maxLength);
    if (end < total) {
      let quietest = end;
      let lowest = Number.POSITIVE_INFINITY;
      const searchFrom = end - Math.floor(maxLength * SEARCH_FRACTION);
      for (let at = searchFrom; at + frame <= end; at += frame) {
        const energy = frameEnergy(samples, at, at + frame);
        if (energy < lowest) {
          lowest = energy;
          quietest = at + Math.floor(frame / 2);
        }
      }
      end = quietest;
    }
    const range = { start, end };
    if (!isSilent(samples, range)) ranges.push(range);
    start = end;
  }

  return ranges;
}
