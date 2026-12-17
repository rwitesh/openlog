import { AppState } from "react-native";
import { fileModelPath } from "react-native-sherpa-onnx";
import { decodeAudioFileToFloatSamples } from "react-native-sherpa-onnx/audio";
import { createSTT } from "react-native-sherpa-onnx/stt";
import type { TranscriptionModel } from "./catalog";
import { getActiveTranscriptionModel, modelDir } from "./model";
import { splitAtPauses } from "./segments";

const SAMPLE_RATE = 16_000;

/** How long a warm model stays in memory after its last use. */
const WARM_IDLE_MS = 60_000;

type Engine = Awaited<ReturnType<typeof createSTT>>;

export class TranscriptionModelMissingError extends Error {
  constructor() {
    super("The transcription model is not downloaded.");
    this.name = "TranscriptionModelMissingError";
  }
}

function toFilePath(uri: string): string {
  return uri.startsWith("file://") ? decodeURIComponent(uri.slice("file://".length)) : uri;
}

function loadEngine(model: TranscriptionModel): Promise<Engine> {
  return createSTT({
    modelPath: fileModelPath(modelDir(model)),
    modelType: model.engine,
    preferInt8: true,
    numThreads: 4,
    // An empty language lets Whisper find the spoken language itself. Other models ignore this.
    modelOptions: { whisper: { language: "", task: "transcribe" } },
  });
}

/*
 * A model takes about 1 GB of memory, so a voice note loads it for one request and releases it
 * after. Dictation keeps it "warm" between clips instead, so a clip does not wait for the model
 * to load. It stays loaded while a clip is recorded and is released a minute after the last use,
 * or when the app goes to the background.
 */
let warm: {
  modelId: string;
  engine: Promise<Engine>;
  timer?: ReturnType<typeof setTimeout>;
} | null = null;

/** Transcriptions run one at a time, so two never share an engine or hold two models. */
let queue: Promise<unknown> = Promise.resolve();

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

/** The warm engine for `model`, loading it if needed. A failed load leaves the slot empty. */
function ensureWarm(model: TranscriptionModel): Promise<Engine> {
  if (warm?.modelId === model.id) return warm.engine;
  const slot = { modelId: model.id, engine: loadEngine(model) };
  warm = slot;
  slot.engine.catch(() => {
    if (warm === slot) warm = null;
  });
  return slot.engine;
}

async function scheduleRelease() {
  if (!warm) return;
  // Timers do not run in the background.
  if (AppState.currentState === "background") return dropWarm();
  clearTimeout(warm.timer);
  warm.timer = setTimeout(() => void releaseTranscriber(), WARM_IDLE_MS);
}

async function dropWarm() {
  if (!warm) return;
  const { engine, timer } = warm;
  clearTimeout(timer);
  warm = null;
  await engine.then((loaded) => loaded.destroy()).catch(() => {});
}

/** Loads the active model in the background and keeps it until `scheduleTranscriberRelease`. */
export function warmTranscriber(): void {
  void serial(async () => {
    const model = await getActiveTranscriptionModel();
    if (!model) return;
    if (warm && warm.modelId !== model.id) await dropWarm();
    clearTimeout(warm?.timer);
    void ensureWarm(model);
  });
}

export function scheduleTranscriberRelease(): void {
  void serial(scheduleRelease);
}

export function releaseTranscriber(): Promise<void> {
  return serial(dropWarm);
}

// A running transcription finishes first, because releases wait in the same queue.
AppState.addEventListener("change", (state) => {
  if (state === "background") void releaseTranscriber();
});

/**
 * Transcribes a voice note on the device. Audio never leaves the phone.
 * Resolves to an empty string when the note holds no speech.
 * With `keepWarm`, the model stays loaded for the next clip, as `warmTranscriber` does.
 */
export function transcribeAudio({
  uri,
  onProgress,
  keepWarm = false,
}: {
  uri: string;
  onProgress?: (fraction: number) => void;
  keepWarm?: boolean;
}): Promise<string> {
  return serial(async () => {
    const model = await getActiveTranscriptionModel();
    if (!model) throw new TranscriptionModelMissingError();

    // A warm engine of another model is released first, so two models are never in memory.
    if (warm && warm.modelId !== model.id) await dropWarm();
    const shared = keepWarm || warm?.modelId === model.id;
    let engine: Engine | undefined;
    try {
      const { samples, sampleRate } = await decodeAudioFileToFloatSamples(
        toFilePath(uri),
        SAMPLE_RATE
      );
      const ranges = splitAtPauses({ samples, sampleRate, maxSeconds: model.maxSegmentSeconds });
      if (ranges.length === 0) return "";

      engine = shared ? await ensureWarm(model) : await loadEngine(model);
      const parts: string[] = [];
      for (const [index, { start, end }] of ranges.entries()) {
        const result = await engine.transcribeSamples(samples.slice(start, end), sampleRate);
        const text = result.text.trim();
        if (text) parts.push(text);
        onProgress?.((index + 1) / ranges.length);
      }
      return parts.join(" ");
    } catch (error) {
      // A broken engine is not kept for the next clip. Without an engine, the audio was the problem.
      if (shared && engine) await dropWarm();
      throw error;
    } finally {
      if (!shared) await engine?.destroy();
      else await scheduleRelease();
    }
  });
}
