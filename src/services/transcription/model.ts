import {
  DocumentDirectoryPath,
  exists,
  hash,
  mkdir,
  moveFile,
  unlink,
  writeFile,
} from "@dr.pogodin/react-native-fs";
import {
  completeHandler,
  createDownloadTask,
  type DownloadTask,
  getExistingDownloadTasks,
  setConfig,
} from "@kesha-antonov/react-native-background-downloader";
import { useSyncExternalStore } from "react";
import { reportError } from "@/shared/utils/devLog";

/**
 * NVIDIA Parakeet TDT 0.6B v3, int8, as converted for sherpa-onnx by its author (CC-BY-4.0).
 * The files come from one commit of the Hugging Face repository, so they cannot change after
 * this code ships. Each file must match its SHA-256 before the app uses it.
 */
const REPOSITORY = "csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
const REVISION = "47ae16ffe8296c615b38407145d645adf5f9e8c0";
const MODEL_FILES = [
  {
    name: "encoder.int8.onnx",
    bytes: 653_312_901,
    sha256: "269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8",
  },
  {
    name: "decoder.int8.onnx",
    bytes: 11_845_274,
    sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
  },
  {
    name: "joiner.int8.onnx",
    bytes: 6_355_277,
    sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
  },
  {
    name: "tokens.txt",
    bytes: 93_939,
    sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
  },
] as const;
type ModelFile = (typeof MODEL_FILES)[number];

const TOTAL_BYTES = MODEL_FILES.reduce((total, file) => total + file.bytes, 0);

export const TRANSCRIPTION_MODEL_LABEL = "Parakeet TDT 0.6B v3 by NVIDIA";
export const TRANSCRIPTION_MODEL_SIZE_LABEL = "About 670 MB";

/** The folder name holds the revision, so files of two revisions never mix. */
export const TRANSCRIPTION_MODEL_DIR = `${DocumentDirectoryPath}/transcription/parakeet-tdt-0.6b-v3-int8-${REVISION.slice(0, 8)}`;
/** Written last, after every file matched its checksum. */
const READY_MARKER = `${TRANSCRIPTION_MODEL_DIR}/.ready`;
const TASK_ID_PREFIX = "transcription-model:";

export type ModelState =
  | { status: "checking" }
  | { status: "missing" }
  | { status: "downloading"; percent: number }
  | { status: "verifying" }
  | { status: "ready" }
  | { status: "failed" };

// Module state, so a download keeps going when the screen that started it closes.
let modelState: ModelState = { status: "checking" };
let downloadRunning = false;
/** Stops each file download that is running. */
const stopFileDownloads = new Set<() => void>();
let stopRequested = false;
let downloaderConfigured = false;
const listeners = new Set<() => void>();

function setModelState(next: ModelState) {
  modelState = next;
  for (const listener of listeners) listener();
}

class DownloadStoppedError extends Error {
  constructor() {
    super("The model download was stopped.");
    this.name = "DownloadStoppedError";
  }
}

function taskId(file: ModelFile): string {
  return `${TASK_ID_PREFIX}${REVISION}:${file.name}`;
}

function fileUrl(file: ModelFile): string {
  return `https://huggingface.co/${REPOSITORY}/resolve/${REVISION}/${file.name}`;
}

function configureDownloader() {
  if (downloaderConfigured) return;
  downloaderConfigured = true;
  // Android shows a notification while the download runs, so it can continue in the background.
  setConfig({
    showNotificationsEnabled: true,
    notificationsGrouping: {
      enabled: false,
      texts: {
        downloadTitle: "Voice model",
        downloadStarting: "Starting download",
        downloadProgress: "Downloading {progress}%",
      },
    },
  });
}

export async function isTranscriptionModelReady(): Promise<boolean> {
  return exists(READY_MARKER);
}

/** Downloads one file to a temporary path. It resolves when the file is complete. */
function downloadFile(
  file: ModelFile,
  partPath: string,
  running: DownloadTask | undefined,
  onBytes: (bytes: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (running?.state === "DONE") {
      completeHandler(running.id);
      resolve();
      return;
    }
    const task =
      running ??
      createDownloadTask({ id: taskId(file), url: fileUrl(file), destination: partPath });
    const stop = () => {
      task.stop().catch(() => {});
      reject(new DownloadStoppedError());
    };
    stopFileDownloads.add(stop);
    task
      .progress(({ bytesDownloaded }) => onBytes(bytesDownloaded))
      .done(() => {
        stopFileDownloads.delete(stop);
        completeHandler(task.id);
        resolve();
      })
      .error(({ error, errorCode }) => {
        stopFileDownloads.delete(stop);
        completeHandler(task.id);
        reject(new Error(`${file.name}: ${error} (${errorCode})`));
      });
    if (!running) task.start();
    else if (running.state === "PAUSED") task.resume().catch(() => {});
  });
}

/** Moves a downloaded file into place only when its checksum matches. */
async function verifyAndPlace(file: ModelFile, partPath: string, targetPath: string) {
  const actual = await hash(partPath, "sha256");
  if (actual.toLowerCase() !== file.sha256) {
    await unlink(partPath);
    throw new Error(`${file.name} does not match its checksum`);
  }
  await moveFile(partPath, targetPath);
}

/**
 * Downloads the model, or joins a download that is already running. Files that are already in
 * place were checked before they were moved, so they are not downloaded again.
 */
export async function downloadTranscriptionModel(): Promise<void> {
  if (downloadRunning) return;
  downloadRunning = true;
  stopRequested = false;
  configureDownloader();
  setModelState({ status: "downloading", percent: 0 });

  const received = new Map<string, number>();
  const report = () => {
    let bytes = 0;
    for (const value of received.values()) bytes += value;
    // The last step checks the large encoder file, which takes a few seconds.
    setModelState(
      bytes >= TOTAL_BYTES
        ? { status: "verifying" }
        : { status: "downloading", percent: Math.floor((bytes / TOTAL_BYTES) * 100) }
    );
  };

  const fetchFile = async (file: ModelFile, runningTasks: DownloadTask[]) => {
    const targetPath = `${TRANSCRIPTION_MODEL_DIR}/${file.name}`;
    if (!(await exists(targetPath))) {
      const partPath = `${targetPath}.part`;
      // A failed or stopped task cannot be continued, so a new one replaces it.
      const running = runningTasks.find(
        (task) => task.id === taskId(file) && task.state !== "FAILED" && task.state !== "STOPPED"
      );
      await downloadFile(file, partPath, running, (bytes) => {
        received.set(file.name, bytes);
        report();
      });
      await verifyAndPlace(file, partPath, targetPath);
    }
    received.set(file.name, file.bytes);
    report();
  };

  try {
    await mkdir(TRANSCRIPTION_MODEL_DIR);
    const runningTasks = await getExistingDownloadTasks();
    // All files download at the same time. Android keeps the download service, and with it the
    // network, only while a download runs, so files started one after another can fail when the
    // app is in the background.
    // The first failure stops the other files in the catch block below.
    await Promise.all(MODEL_FILES.map((file) => fetchFile(file, runningTasks)));
    await writeFile(READY_MARKER, REVISION, "utf8");
    setModelState({ status: "ready" });
  } catch (error) {
    for (const stop of stopFileDownloads) stop();
    if (stopRequested || error instanceof DownloadStoppedError) {
      setModelState({ status: "missing" });
      return;
    }
    reportError("transcription:download", error);
    setModelState({ status: "failed" });
  } finally {
    stopFileDownloads.clear();
    downloadRunning = false;
  }
}

export function stopTranscriptionModelDownload(): void {
  stopRequested = true;
  for (const stop of stopFileDownloads) stop();
}

export async function removeTranscriptionModel(): Promise<void> {
  stopTranscriptionModelDownload();
  if (await exists(TRANSCRIPTION_MODEL_DIR)) await unlink(TRANSCRIPTION_MODEL_DIR);
  setModelState({ status: "missing" });
}

/** Reads the state once: ready, or a download that kept running while the app was closed. */
async function loadModelState() {
  if (await isTranscriptionModelReady()) {
    setModelState({ status: "ready" });
    return;
  }
  const runningTasks = await getExistingDownloadTasks();
  if (runningTasks.some((task) => task.id.startsWith(`${TASK_ID_PREFIX}${REVISION}:`))) {
    void downloadTranscriptionModel();
    return;
  }
  setModelState({ status: "missing" });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (modelState.status === "checking") {
    loadModelState().catch((error) => {
      reportError("transcription:modelStatus", error);
      if (modelState.status === "checking") setModelState({ status: "missing" });
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

export function useTranscriptionModelState(): ModelState {
  return useSyncExternalStore(subscribe, () => modelState);
}
