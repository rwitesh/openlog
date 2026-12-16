import { startBackupService } from "@/services/backup/service";
import { type DriveActivity, getDriveActivity, subscribeDriveBackup } from "./state";

/** What a run does now, for its row and its notification. Null when nothing runs. */
export function driveActivityText(activity: DriveActivity): string | null {
  if (activity.kind === "backup") {
    if (activity.phase === "checking")
      return `Checking files (${activity.done} of ${activity.total})`;
    if (activity.phase === "uploading")
      return `Uploading files (${activity.done} of ${activity.total})`;
    if (activity.phase === "finishing") return "Saving the backup";
    return "Preparing the backup";
  }
  if (activity.kind === "restore") {
    if (activity.phase === "downloading") {
      return `Downloading files (${activity.done} of ${activity.total})`;
    }
    if (activity.phase === "restoring") return "Restoring your timeline";
    return "Reading the backup";
  }
  return null;
}

/** Shows a run in the progress notification until the returned function ends it. */
export function showDriveRun({ title, onStop }: { title: string; onStop: () => void }): () => void {
  const progress = () => {
    const activity = getDriveActivity();
    const text = driveActivityText(activity);
    if (activity.kind === "idle" || !text) return null;
    // A restore that replaces the timeline cannot stop halfway.
    const canStop = activity.phase !== "restoring";
    return { text, done: activity.done, total: activity.total, canStop };
  };
  const service = startBackupService({ title, onStop, progress: progress() ?? { text: "" } });
  const unsubscribe = subscribeDriveBackup(() => {
    const next = progress();
    if (next) service.update(next);
  });
  return () => {
    unsubscribe();
    service.end();
  };
}
