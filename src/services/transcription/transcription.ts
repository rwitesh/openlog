import { fileModelPath } from "react-native-sherpa-onnx";
import { decodeAudioFileToFloatSamples } from "react-native-sherpa-onnx/audio";
import { createSTT } from "react-native-sherpa-onnx/stt";
import { getActiveTranscriptionModel, modelDir } from "./model";
import { splitAtPauses } from "./segments";

const SAMPLE_RATE = 16_000;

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
  const model = await getActiveTranscriptionModel();
  if (!model) throw new TranscriptionModelMissingError();

  const { samples, sampleRate } = await decodeAudioFileToFloatSamples(toFilePath(uri), SAMPLE_RATE);
  const ranges = splitAtPauses({ samples, sampleRate, maxSeconds: model.maxSegmentSeconds });
  if (ranges.length === 0) return "";

  // A model takes about 1 GB of memory, so it is loaded for each request and released after.
  const engine = await createSTT({
    modelPath: fileModelPath(modelDir(model)),
    modelType: model.engine,
    preferInt8: true,
    numThreads: 4,
    // An empty language lets Whisper find the spoken language itself. Other models ignore this.
    modelOptions: { whisper: { language: "", task: "transcribe" } },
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
