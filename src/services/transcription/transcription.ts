import { fileModelPath } from "react-native-sherpa-onnx";
import { decodeAudioFileToFloatSamples } from "react-native-sherpa-onnx/audio";
import { createSTT } from "react-native-sherpa-onnx/stt";
import { isTranscriptionModelReady, TRANSCRIPTION_MODEL_DIR } from "./model";
import { splitAtPauses } from "./segments";

export {
  downloadTranscriptionModel,
  type ModelState,
  removeTranscriptionModel,
  stopTranscriptionModelDownload,
  TRANSCRIPTION_MODEL_LABEL,
  TRANSCRIPTION_MODEL_SIZE_LABEL,
  useTranscriptionModelState,
} from "./model";

const SAMPLE_RATE = 16_000;
/** Shorter segments keep memory use low on phones with little RAM. */
const MAX_SEGMENT_SECONDS = 60;

export class TranscriptionModelMissingError extends Error {
  constructor() {
    super("The transcription model is not downloaded.");
    this.name = "TranscriptionModelMissingError";
  }
}

function toFilePath(uri: string): string {
  return uri.startsWith("file://") ? decodeURIComponent(uri.slice("file://".length)) : uri;
}

/**
 * Transcribes a voice note on the device. Audio never leaves the phone.
 * Resolves to an empty string when the note holds no speech.
 */
export async function transcribeAudio({
  uri,
  onProgress,
}: {
  uri: string;
  onProgress?: (fraction: number) => void;
}): Promise<string> {
  if (!(await isTranscriptionModelReady())) throw new TranscriptionModelMissingError();

  const { samples, sampleRate } = await decodeAudioFileToFloatSamples(toFilePath(uri), SAMPLE_RATE);
  const ranges = splitAtPauses({ samples, sampleRate, maxSeconds: MAX_SEGMENT_SECONDS });
  if (ranges.length === 0) return "";

  // The model takes about 700 MB of memory, so it is loaded for each request and released after.
  const engine = await createSTT({
    modelPath: fileModelPath(TRANSCRIPTION_MODEL_DIR),
    modelType: "nemo_transducer",
    preferInt8: true,
    numThreads: 4,
  });
  try {
    const parts: string[] = [];
    for (const [index, { start, end }] of ranges.entries()) {
      const result = await engine.transcribeSamples(samples.slice(start, end), sampleRate);
      const text = result.text.trim();
      if (text) parts.push(text);
      onProgress?.((index + 1) / ranges.length);
    }
    return parts.join(" ");
  } finally {
    await engine.destroy();
  }
}
