import { Platform } from "react-native";
import { analytics } from "@/config/analytics";
import { formatBytes } from "@/shared/utils/appInfo";
import { logDevWarning } from "@/shared/utils/devLog";

type NotificationsModule = typeof import("expo-notifications");
let cachedModule: NotificationsModule | null = null;
let isHandlerConfigured = false;

function getNotifications(): NotificationsModule | null {
  if (!cachedModule) {
    try {
      cachedModule = require("expo-notifications") as NotificationsModule;
    } catch (error) {
      logDevWarning("notifications:require", error);
      return null;
    }
  }

  if (cachedModule && !isHandlerConfigured) {
    try {
      cachedModule.setNotificationHandler({
        handleNotification: async () => ({
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
      isHandlerConfigured = true;
    } catch (error) {
      logDevWarning("notifications:setHandler", error);
    }
  }

  return cachedModule;
}

let channelConfigured = false;

async function ensureBackupChannel(Notifications: NotificationsModule): Promise<void> {
  if (Platform.OS !== "android" || channelConfigured) {
    return;
  }

  try {
    await Notifications.setNotificationChannelAsync("backup", {
      name: "Backup & restore",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#8B5CF6",
    });
    channelConfigured = true;
  } catch (error) {
    logDevWarning("notifications:ensureBackupChannel", error);
  }
}

/** Requests notification permission if not granted; the OS itself never re-prompts after a decision. */
export async function requestNotificationPermission(): Promise<boolean> {
  const Notifications = getNotifications();
  if (!Notifications) {
    return false;
  }

  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    // The OS shows the dialog only while undecided, so repeated calls never nag.
    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      if (existingStatus === "undetermined") {
        analytics.capture("notification_permission_prompted", {
          granted: status === "granted",
        });
      }
      finalStatus = status;
    }

    if (Platform.OS === "android") {
      await ensureBackupChannel(Notifications);
    }

    return finalStatus === "granted";
  } catch (error) {
    logDevWarning("notifications:requestPermission", error);
    return false;
  }
}

/**
 * Dispatches an immediate local notification.
 */
export async function sendLocalNotification(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications) {
    return;
  }

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        data,
      },
      trigger: null,
    });
  } catch (error) {
    logDevWarning("notifications:sendLocalNotification", error);
  }
}

/** One ID, so the result of a run replaces the result of the run before it. */
const BACKUP_RESULT_ID = "openlog-backup-result";

async function notifyBackupEnd(title: string, body: string): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications) return;

  await ensureBackupChannel(Notifications);

  try {
    await Notifications.scheduleNotificationAsync({
      identifier: BACKUP_RESULT_ID,
      content: { title, body, sound: true },
      trigger: Platform.OS === "android" ? { channelId: "backup" } : null,
    });
  } catch (error) {
    logDevWarning("notifications:notifyBackupEnd", error);
  }
}

/**
 * Notifies the user when an archive export has completed packing and saving.
 */
export function notifyBackupExportComplete(entryCount: number, byteSize?: number): Promise<void> {
  const sizeText = byteSize ? ` (${formatBytes(byteSize)})` : "";
  return notifyBackupEnd(
    "Backup saved",
    `${entryCount.toLocaleString()} ${entryCount === 1 ? "entry" : "entries"}${sizeText}.`
  );
}

/**
 * Notifies the user when an archive import has completed.
 */
export function notifyBackupImportComplete(importedCount: number): Promise<void> {
  return notifyBackupEnd(
    "Restore complete",
    `${importedCount.toLocaleString()} ${importedCount === 1 ? "entry" : "entries"} restored.`
  );
}

/**
 * Notifies the user when an archive export or import operation fails.
 */
export function notifyBackupError(title: string, body: string): Promise<void> {
  return notifyBackupEnd(title, body);
}
