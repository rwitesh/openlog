import { type NativeModule, requireOptionalNativeModule } from "expo";
import { AppRegistry, Platform } from "react-native";

import { reportError } from "@/shared/utils/devLog";

export interface BackupProgress {
  text: string;
  done?: number;
  /** Without a total, the notification shows a bar without an end. */
  total?: number;
  canStop?: boolean;
}

interface NativeProgress extends Required<BackupProgress> {
  title: string;
}

declare class BackupServiceModule extends NativeModule<{ onStop: () => void }> {
  start(progress: NativeProgress): void;
  update(progress: NativeProgress): void;
}

const native =
  Platform.OS === "android"
    ? requireOptionalNativeModule<BackupServiceModule>("BackupService")
    : null;

interface Run {
  title: string;
  onStop: () => void;
  progress: BackupProgress;
}

/** Android drops notification updates that come faster than this. */
const UPDATE_INTERVAL_MS = 500;

const runs: Run[] = [];
let onAllEnded: (() => void)[] = [];
let lastUpdateAt = 0;

// The service lives as long as this task, so it stops by itself when the last run ends.
AppRegistry.registerHeadlessTask("BackupService", () => async () => {
  if (runs.length > 0) await new Promise<void>((resolve) => onAllEnded.push(resolve));
});

// The notification shows the newest run, so its Stop button stops that one.
native?.addListener("onStop", () => runs.at(-1)?.onStop());

function nativeProgress({ title, progress }: Run): NativeProgress {
  const { text, done = 0, total = 0, canStop = true } = progress;
  return { title, text, done, total, canStop };
}

/**
 * Runs an Android foreground service, with a progress notification, for a backup or restore that
 * the person started. The run then continues when they leave the app or the screen turns off.
 * Call it while the app is visible, and call `end` when the run ends in any way.
 */
export function startBackupService(run: Run): {
  update: (progress: BackupProgress) => void;
  end: () => void;
} {
  const active = { ...run };
  runs.push(active);
  try {
    native?.start(nativeProgress(active));
  } catch (error) {
    // The run still works while the app is visible.
    reportError("backup:startService", error);
  }
  const show = () => {
    const newest = runs.at(-1);
    if (!newest) return;
    lastUpdateAt = Date.now();
    native?.update(nativeProgress(newest));
  };
  return {
    update: (progress) => {
      const sameStep = (progress.total ?? 0) === (active.progress.total ?? 0);
      active.progress = progress;
      if (sameStep && progress.total && Date.now() - lastUpdateAt < UPDATE_INTERVAL_MS) return;
      show();
    },
    end: () => {
      const index = runs.indexOf(active);
      if (index === -1) return;
      runs.splice(index, 1);
      if (runs.length > 0) {
        show();
        return;
      }
      for (const resolve of onAllEnded) resolve();
      onAllEnded = [];
    },
  };
}
