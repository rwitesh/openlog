import {
  DocumentDirectoryPath,
  exists,
  hash,
  mkdir,
  moveFile,
  readFile,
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
import {
  findTranscriptionModel,
  type ModelFile,
  modelBytes,
  modelFileUrl,
  TRANSCRIPTION_MODELS,
  type TranscriptionModel,
} from "./catalog";

/** Every model has its own folder here. The folder name holds the revision, so versions never mix. */
const MODELS_ROOT = `${DocumentDirectoryPath}/transcription`;
/** Holds the ID of the model that transcribes. It is kept on the phone, as the files are. */
const ACTIVE_MODEL_FILE = `${MODELS_ROOT}/active_model`;
const TASK_ID_PREFIX = "transcription-model:";

export function modelDir(model: TranscriptionModel): string {
  return `${MODELS_ROOT}/${model.id}-${model.revision.slice(0, 8)}`;
}

/** Written last, after every file of the model matched its checksum. */
function readyMarker(model: TranscriptionModel): string {
  return `${modelDir(model)}/.ready`;
}

function taskId(model: TranscriptionModel, file: ModelFile): string {
  return `${TASK_ID_PREFIX}${model.id}:${model.revision}:${file.name}`;
}

export type ModelStatus =
  | { status: "missing" }
  | { status: "downloading"; percent: number }
  | { status: "verifying" }
  | { status: "ready" }
  | { status: "failed" };

export interface ModelsState {
  /** False until the files on the phone were read once. */
  loaded: boolean;
  /** The model that transcribes. It is always a ready model, or null when none is ready. */
  activeId: string | null;
  statuses: Readonly<Record<string, ModelStatus>>;
}

// Module state, so a download keeps going when the screen that started it closes.
let state: ModelsState = {
  loaded: false,
  activeId: null,
  statuses: Object.fromEntries(
    TRANSCRIPTION_MODELS.map((model) => [model.id, { status: "missing" }])
  ),
};
let loading: Promise<void> | null = null;
/** Only one model downloads at a time, so it gets the whole connection. */
let downloadingId: string | null = null;
let stopRequested = false;
/** Stops each file download that is running. */
const stopFileDownloads = new Set<() => void>();
let downloaderConfigured = false;
const listeners = new Set<() => void>();

function update(next: Partial<ModelsState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function setStatus(model: TranscriptionModel, status: ModelStatus) {
  update({ statuses: { ...state.statuses, [model.id]: status } });
}

function isReady(id: string | null): boolean {
  return id !== null && state.statuses[id]?.status === "ready";
}

async function saveActiveModel(id: string | null) {
  update({ activeId: id });
  if (id === null) {
    if (await exists(ACTIVE_MODEL_FILE)) await unlink(ACTIVE_MODEL_FILE);
    return;
  }
  await mkdir(MODELS_ROOT);
  await writeFile(ACTIVE_MODEL_FILE, id, "utf8");
}

/** The first ready model in catalog order, for when the active model is gone. */
function firstReadyId(): string | null {
  return TRANSCRIPTION_MODELS.find((model) => isReady(model.id))?.id ?? null;
}

function configureDownloader() {
  if (downloaderConfigured) return;
  downloaderConfigured = true;
  // Android shows a notification while the download runs, so it can continue in the background.
  // A model is several files that download at once. "summaryOnly" groups them by model into one
  // notification with the combined progress, instead of one notification per file.
  setConfig({
    showNotificationsEnabled: true,
    notificationsGrouping: {
      enabled: true,
      mode: "summaryOnly",
      texts: {
        downloadTitle: "Voice model",
        downloadStarting: "Starting download",
        downloadProgress: "Downloading {progress}%",
        groupTitle: "Voice model",
        groupText: "Downloading",
      },
    },
  });
}

class DownloadStoppedError extends Error {
  constructor() {
    super("The model download was stopped.");
    this.name = "DownloadStoppedError";
  }
}

/** Downloads one file to a temporary path. It resolves when the file is complete. */
function downloadFile(
  model: TranscriptionModel,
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
      createDownloadTask({
        id: taskId(model, file),
        url: modelFileUrl(model, file),
        destination: partPath,
        groupId: model.id,
        groupName: model.name,
      });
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
 * Downloads a model, or joins its download when one is already running. Files that are already in
 * place were checked before they were moved, so they are not downloaded again.
 */
export async function downloadTranscriptionModel(id: string): Promise<void> {
  const model = findTranscriptionModel(id);
  if (!model || downloadingId !== null) return;
  downloadingId = model.id;
  stopRequested = false;
  configureDownloader();
  setStatus(model, { status: "downloading", percent: 0 });

  const totalBytes = modelBytes(model);
  const received = new Map<string, number>();
  const report = () => {
    let bytes = 0;
    for (const value of received.values()) bytes += value;
    // The last step checks the large encoder file, which takes a few seconds.
    setStatus(
      model,
      bytes >= totalBytes
        ? { status: "verifying" }
        : { status: "downloading", percent: Math.floor((bytes / totalBytes) * 100) }
    );
  };

  const fetchFile = async (file: ModelFile, runningTasks: DownloadTask[]) => {
    const targetPath = `${modelDir(model)}/${file.name}`;
    if (!(await exists(targetPath))) {
      // A failed or stopped task cannot be continued, so a new one replaces it.
      const running = runningTasks.find(
        (task) =>
          task.id === taskId(model, file) && task.state !== "FAILED" && task.state !== "STOPPED"
      );
      const partPath = `${targetPath}.part`;
      await downloadFile(model, file, partPath, running, (bytes) => {
        received.set(file.name, bytes);
        report();
      });
      await verifyAndPlace(file, partPath, targetPath);
    }
    received.set(file.name, file.bytes);
    report();
  };

  try {
    await mkdir(modelDir(model));
    const runningTasks = await getExistingDownloadTasks();
    // All files download at the same time. Android keeps the download service, and with it the
    // network, only while a download runs, so files started one after another can fail when the
    // app is in the background. The first failure stops the other files in the catch block.
    await Promise.all(model.files.map((file) => fetchFile(file, runningTasks)));
    await writeFile(readyMarker(model), model.revision, "utf8");
    setStatus(model, { status: "ready" });
    if (!isReady(state.activeId)) await saveActiveModel(model.id);
  } catch (error) {
    for (const stop of stopFileDownloads) stop();
    if (stopRequested || error instanceof DownloadStoppedError) {
      setStatus(model, { status: "missing" });
      return;
    }
    reportError("transcription:download", error);
    setStatus(model, { status: "failed" });
  } finally {
    stopFileDownloads.clear();
    downloadingId = null;
  }
}

export function stopTranscriptionModelDownload(): void {
  stopRequested = true;
  for (const stop of stopFileDownloads) stop();
}

export async function setActiveTranscriptionModel(id: string): Promise<void> {
  if (isReady(id)) await saveActiveModel(id);
}

export async function removeTranscriptionModel(id: string): Promise<void> {
  const model = findTranscriptionModel(id);
  if (!model) return;
  if (downloadingId === model.id) stopTranscriptionModelDownload();
  if (await exists(modelDir(model))) await unlink(modelDir(model));
  setStatus(model, { status: "missing" });
  if (state.activeId === model.id) await saveActiveModel(firstReadyId());
}

/** Reads the models on the phone once, and joins a download that kept running while the app was closed. */
function loadModels(): Promise<void> {
  loading ??= (async () => {
    const statuses: Record<string, ModelStatus> = {};
    for (const model of TRANSCRIPTION_MODELS) {
      statuses[model.id] = { status: (await exists(readyMarker(model))) ? "ready" : "missing" };
    }
    update({ statuses });

    const savedId = (await exists(ACTIVE_MODEL_FILE))
      ? (await readFile(ACTIVE_MODEL_FILE, "utf8")).trim()
      : null;
    const activeId = isReady(savedId) ? savedId : firstReadyId();
    if (activeId !== savedId) await saveActiveModel(activeId);
    update({ loaded: true, activeId });

    const runningTasks = await getExistingDownloadTasks();
    const running = TRANSCRIPTION_MODELS.find(
      (model) =>
        statuses[model.id].status !== "ready" &&
        runningTasks.some(
          (task) =>
            task.id.startsWith(`${TASK_ID_PREFIX}${model.id}:`) &&
            task.state !== "FAILED" &&
            task.state !== "STOPPED"
        )
    );
    if (running) void downloadTranscriptionModel(running.id);
  })().catch((error) => {
    reportError("transcription:loadModels", error);
    update({ loaded: true });
  });
  return loading;
}

/** The model that transcribes, or null when no model is ready on the phone. */
export async function getActiveTranscriptionModel(): Promise<TranscriptionModel | null> {
  await loadModels();
  return isReady(state.activeId) ? (findTranscriptionModel(state.activeId ?? "") ?? null) : null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void loadModels();
  return () => {
    listeners.delete(listener);
  };
}

export function useTranscriptionModels(): ModelsState {
  return useSyncExternalStore(subscribe, () => state);
}
