import {
  DocumentDirectoryPath,
  exists,
  hash,
  mkdir,
  moveFile,
  readFile,
  stat,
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
import * as Battery from "expo-battery";
import * as Device from "expo-device";
import { Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { phoneSpaceProblem } from "@/services/backup/utils/storage";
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

interface ModelDownload {
  modelId: string;
  stopped: boolean;
  /** Stops each file download that is running. */
  stopFiles: Set<() => Promise<void>>;
}

/** Only one model downloads at a time, so it gets the whole connection. */
let download: ModelDownload | null = null;
/** Removes the files of the last stopped or failed download. The next download waits for it. */
let cleanup: Promise<void> = Promise.resolve();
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
function downloadFile({
  model,
  file,
  partPath,
  running,
  stopFiles,
  onBytes,
}: {
  model: TranscriptionModel;
  file: ModelFile;
  partPath: string;
  running: DownloadTask | undefined;
  stopFiles: ModelDownload["stopFiles"];
  onBytes: (bytes: number) => void;
}): Promise<void> {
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
      reject(new DownloadStoppedError());
      return task.stop().catch(() => {});
    };
    stopFiles.add(stop);
    task
      .progress(({ bytesDownloaded }) => onBytes(bytesDownloaded))
      .done(() => {
        stopFiles.delete(stop);
        completeHandler(task.id);
        resolve();
      })
      .error(({ error, errorCode }) => {
        stopFiles.delete(stop);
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

/** Resolves when the native downloads are stopped. */
async function stopDownload(current: ModelDownload): Promise<void> {
  current.stopped = true;
  await Promise.all([...current.stopFiles].map((stop) => stop()));
}

/** The size of the files that are not in place yet. */
async function missingBytes(model: TranscriptionModel): Promise<number> {
  let bytes = 0;
  for (const file of model.files) {
    if (!(await exists(`${modelDir(model)}/${file.name}`))) bytes += file.bytes;
  }
  return bytes;
}

/**
 * Frees the space of a download that did not finish. With `keepChecked`, the files that matched
 * their checksum stay for the next try, but only if the phone has space for the other files.
 */
async function removeUnfinished(model: TranscriptionModel, keepChecked: boolean): Promise<void> {
  if (keepChecked) {
    for (const file of model.files) {
      const partPath = `${modelDir(model)}/${file.name}.part`;
      // The downloader always starts a new task at byte 0, so a partial file has no use.
      if (await exists(partPath)) await unlink(partPath);
    }
    if ((await missingBytes(model)) <= Paths.availableDiskSpace) return;
  }
  if (await exists(modelDir(model))) await unlink(modelDir(model));
}

/**
 * Whether the phone has enough memory to run the model. A phone reports less memory than it is
 * sold with, because the system keeps a part of it, so 80% is enough. Unknown memory passes.
 */
export function hasMemoryForModel(model: TranscriptionModel): boolean {
  return Device.totalMemory === null || Device.totalMemory >= model.minMemoryGB * 0.8e9;
}

/** What to tell the person when the phone has no space for the rest of the model, or null. */
export async function modelSpaceProblem(model: TranscriptionModel): Promise<string | null> {
  // A stopped download can still be removing its files.
  await cleanup;
  return phoneSpaceProblem(await missingBytes(model));
}

/** Whether the battery is below 20% and does not charge. An unknown battery is not low. */
export async function isBatteryLow(): Promise<boolean> {
  try {
    const { batteryLevel, batteryState } = await Battery.getPowerStateAsync();
    return (
      batteryState === Battery.BatteryState.UNPLUGGED && batteryLevel >= 0 && batteryLevel < 0.2
    );
  } catch (error) {
    reportError("transcription:battery", error);
    return false;
  }
}

/**
 * Downloads a model, or joins its download when one is already running. Files that are already in
 * place were checked before they were moved, so they are not downloaded again.
 */
export async function downloadTranscriptionModel(id: string): Promise<void> {
  const model = findTranscriptionModel(id);
  if (!model || download !== null) return;
  const current: ModelDownload = { modelId: model.id, stopped: false, stopFiles: new Set() };
  download = current;
  configureDownloader();
  setStatus(model, { status: "downloading", percent: 0 });

  const totalBytes = modelBytes(model);
  const received = new Map<string, number>();
  const report = () => {
    // A file can finish its check after the download stopped. The status must not change then.
    if (current.stopped) return;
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
      // The downloader reports a file that finished while the app was closed only once. After
      // that, the size shows that the file is complete.
      const complete =
        !running && (await exists(partPath)) && (await stat(partPath)).size === file.bytes;
      if (current.stopped) throw new DownloadStoppedError();
      const onBytes = (bytes: number) => {
        received.set(file.name, bytes);
        report();
      };
      if (complete) onBytes(file.bytes);
      else {
        const { stopFiles } = current;
        await downloadFile({ model, file, partPath, running, stopFiles, onBytes });
      }
      await verifyAndPlace(file, partPath, targetPath);
    }
    received.set(file.name, file.bytes);
    report();
  };

  let files: Promise<void>[] = [];
  try {
    await cleanup;
    await mkdir(modelDir(model));
    const runningTasks = await getExistingDownloadTasks();
    // All files download at the same time. Android keeps the download service, and with it the
    // network, only while a download runs, so files started one after another can fail when the
    // app is in the background. The first failure stops the other files in the catch block.
    files = model.files.map((file) => fetchFile(file, runningTasks));
    await Promise.all(files);
    if (current.stopped) throw new DownloadStoppedError();
    await writeFile(readyMarker(model), model.revision, "utf8");
    setStatus(model, { status: "ready" });
    if (!isReady(state.activeId)) await saveActiveModel(model.id);
  } catch (error) {
    const stoppedByPerson = current.stopped;
    // A checksum test cannot be stopped, so the files are removed only after every file settled.
    cleanup = stopDownload(current)
      .then(() => Promise.allSettled(files))
      .then(() => removeUnfinished(model, !stoppedByPerson))
      .catch((cleanupError) => reportError("transcription:removeUnfinished", cleanupError));
    if (stoppedByPerson) {
      setStatus(model, { status: "missing" });
      return;
    }
    reportError("transcription:download", error);
    setStatus(model, { status: "failed" });
  } finally {
    download = null;
  }
}

export function stopTranscriptionModelDownload(): void {
  if (download) void stopDownload(download);
}

export async function setActiveTranscriptionModel(id: string): Promise<void> {
  if (isReady(id)) await saveActiveModel(id);
}

export async function removeTranscriptionModel(id: string): Promise<void> {
  const model = findTranscriptionModel(id);
  if (!model) return;
  if (download?.modelId === model.id) stopTranscriptionModelDownload();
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
