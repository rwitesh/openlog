import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useMemo, useState } from "react";
import { convertAudioToWav16k } from "react-native-sherpa-onnx/audio";
import { logDevWarning } from "@/shared/utils/devLog";
import { WAVEFORM_BAR_COUNT } from "./constants";
import { findWavData, levelsFromPcm } from "./levels";

const WAV_HEADER_BYTES = 4096;

/**
 * About one hour from the recorder. The conversion blocks other native calls, such as dialogs, for
 * about 8 seconds at this size, and its temporary file takes 115 MB. A longer note gets even bars.
 */
const MAX_SOURCE_BYTES = 60_000_000;

const levelsDirectory = () => new Directory(Paths.cache, "waveforms");

/** Recordings never change after they are written, so the name and size identify the levels. */
function cacheFile(source: File): File {
  return new File(levelsDirectory(), `${source.name}-${source.size}.json`);
}

function readCachedLevels(uri: string): number[] | null {
  try {
    const source = new File(uri);
    if (!source.exists) return null;
    const cached = cacheFile(source);
    if (!cached.exists) return null;
    const levels: unknown = JSON.parse(cached.textSync());
    return Array.isArray(levels) &&
      levels.length === WAVEFORM_BAR_COUNT &&
      levels.every((level) => typeof level === "number")
      ? levels
      : null;
  } catch {
    return null;
  }
}

/** Converts to a temporary WAV file on disk, so a long recording is never held in memory. */
async function measureLevels(uri: string): Promise<number[] | null> {
  const source = new File(uri);
  if (!source.exists || source.size > MAX_SOURCE_BYTES) return null;
  levelsDirectory().create({ idempotent: true, intermediates: true });
  const target = cacheFile(source);
  const wav = new File(levelsDirectory(), "measuring.wav");

  try {
    const toPath = (file: File) => decodeURIComponent(file.uri.replace("file://", ""));
    await convertAudioToWav16k(toPath(source), toPath(wav));

    const handle = wav.open();
    try {
      const data = findWavData(handle.readBytes(WAV_HEADER_BYTES));
      if (!data) throw new Error("The converted audio has no samples.");
      // The converter reports success even when the storage fills up and cuts the file short.
      if (data.size > wav.size - data.offset) throw new Error("The converted audio is incomplete.");
      const levels = levelsFromPcm({
        sampleCount: Math.floor(data.size / 2),
        barCount: WAVEFORM_BAR_COUNT,
        read: (start, length) => {
          handle.offset = data.offset + start * 2;
          const bytes = handle.readBytes(length * 2);
          return new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
        },
      });
      target.write(JSON.stringify(levels));
      return levels;
    } finally {
      handle.close();
    }
  } finally {
    if (wav.exists) wav.delete();
  }
}

/** Recordings are measured one at a time: they share the temporary file. */
let queue: Promise<unknown> = Promise.resolve();

/** Bar heights (0–1) measured from a recording, or null until they are known. */
export function useNoteLevels(uri: string): number[] | null {
  const cached = useMemo(() => readCachedLevels(uri), [uri]);
  const [measured, setMeasured] = useState<{ uri: string; levels: number[] } | null>(null);
  const levels = measured?.uri === uri ? measured.levels : cached;

  useEffect(() => {
    if (levels) return;
    let mounted = true;
    queue = queue.then(async () => {
      // A row that scrolled away gives up its turn.
      if (!mounted) return;
      try {
        const result = readCachedLevels(uri) ?? (await measureLevels(uri));
        if (mounted && result) setMeasured({ uri, levels: result });
      } catch (error) {
        logDevWarning("audio:noteLevels", error);
      }
    });
    return () => {
      mounted = false;
    };
  }, [uri, levels]);

  return levels;
}
