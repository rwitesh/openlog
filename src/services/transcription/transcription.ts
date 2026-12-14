import { useSyncExternalStore } from "react";
import { fileModelPath } from "react-native-sherpa-onnx";
import { decodeAudioFileToFloatSamples } from "react-native-sherpa-onnx/audio";
import {
  deleteModel,
  ensureModel,
  getModelPath,
  isModelDownloaded,
  ModelCategory,
} from "react-native-sherpa-onnx/download";
import { createSTT } from "react-native-sherpa-onnx/stt";
import { reportError } from "@/shared/utils/devLog";
import { splitAtPauses } from "./segments";

/**
 * NVIDIA Parakeet TDT 0.6B v3, int8, from the sherpa-onnx `asr-models` release (CC-BY-4.0).
 * It reads 25 European languages and writes punctuation and capital letters.
 */
const MODEL_ID = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
export const TRANSCRIPTION_MODEL_LABEL = "Parakeet TDT 0.6B v3 by NVIDIA";
export const TRANSCRIPTION_MODEL_SIZE_LABEL = "About 490 MB";

const SAMPLE_RATE = 16_000;
/** Shorter segments keep memory use low on phones with little RAM. */
const MAX_SEGMENT_SECONDS = 60;

export type ModelState =
  | { status: "checking" }
  | { status: "missing" }
  | { status: "downloading"; percent: number }
  | { status: "ready" }
  | { status: "failed" };

// Module state, so a download keeps going when the screen that started it closes.
let modelState: ModelState = { status: "checking" };
let downloadAbort: AbortController | null = null;
const listeners = new Set<() => void>();

function setModelState(next: ModelState) {
  modelState = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (modelState.status === "checking") {
    isModelDownloaded(ModelCategory.Stt, MODEL_ID)
      .then((ready) => {
        if (modelState.status === "checking")
          setModelState({ status: ready ? "ready" : "missing" });
      })
      .catch((error) => {
        reportError("transcription:modelStatus", error);
        if (modelState.status === "checking") setModelState({ status: "missing" });
      });
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Downloads the model. A stopped download resumes from where it stopped. */
export async function downloadTranscriptionModel(): Promise<void> {
  if (downloadAbort) return;
  const controller = new AbortController();
  downloadAbort = controller;
  setModelState({ status: "downloading", percent: 0 });
  try {
    await ensureModel(ModelCategory.Stt, MODEL_ID, {
      signal: controller.signal,
      verifyChecksum: true,
      deleteArchiveAfterExtract: true,
      onProgress: ({ percent, phase }) => {
        // Extraction is the short last step, so it fills the last part of the bar.
        const overall = phase === "downloading" ? percent * 0.9 : 90 + percent * 0.1;
        setModelState({ status: "downloading", percent: Math.round(overall) });
      },
    });
    setModelState({ status: "ready" });
  } catch (error) {
    if (controller.signal.aborted) {
      setModelState({ status: "missing" });
      return;
    }
    reportError("transcription:download", error);
    setModelState({ status: "failed" });
  } finally {
    downloadAbort = null;
  }
}

export function stopTranscriptionModelDownload(): void {
  downloadAbort?.abort();
}

export async function removeTranscriptionModel(): Promise<void> {
  downloadAbort?.abort();
  await deleteModel(ModelCategory.Stt, MODEL_ID);
  setModelState({ status: "missing" });
}

export function useTranscriptionModelState(): ModelState {
  return useSyncExternalStore(subscribe, () => modelState);
}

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
  const modelDir = await getModelPath(ModelCategory.Stt, MODEL_ID);
  if (!modelDir) throw new TranscriptionModelMissingError();

  const { samples, sampleRate } = await decodeAudioFileToFloatSamples(toFilePath(uri), SAMPLE_RATE);
  const ranges = splitAtPauses({ samples, sampleRate, maxSeconds: MAX_SEGMENT_SECONDS });
  if (ranges.length === 0) return "";

  // The model takes about 700 MB of memory, so it is loaded for each request and released after.
  const engine = await createSTT({
    modelPath: fileModelPath(modelDir),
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
