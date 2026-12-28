import { applicationId } from "expo-application";
import { File, Paths } from "expo-file-system";
import { Linking, Platform } from "react-native";
import { analytics } from "@/config/analytics";
import { logDevWarning } from "@/shared/utils/devLog";
import { formatBytes, formatEntryCount } from "@/shared/utils/format";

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

/** How often OpenLog asked the person on this device to turn on notifications. */
interface NotificationAsks {
  count: number;
  lastAt: number;
}

/** The first ask and one reminder. After that, only the note in Data & backup offers notifications. */
const MAX_ASKS = 2;
const REMINDER_WAIT_MS = 14 * 24 * 60 * 60 * 1000;

function asksFile(): File {
  return new File(Paths.document, "notification-asks.json");
}

function readAsks(): NotificationAsks {
  try {
    const file = asksFile();
    if (file.exists) return JSON.parse(file.textSync()) as NotificationAsks;
  } catch (error) {
    logDevWarning("notifications:readAsks", error);
  }
  return { count: 0, lastAt: 0 };
}

/** True when the phone blocks notifications, or when the person did not choose yet. */
export async function areNotificationsOff(): Promise<boolean> {
  const Notifications = getNotifications();
  if (!Notifications) return false;

  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status !== "granted";
  } catch (error) {
    logDevWarning("notifications:getPermission", error);
    return false;
  }
}

/**
 * Shows the system dialog. After two refusals Android shows nothing, and only the phone settings
 * can turn notifications on.
 */
export async function askForNotifications(source: "onboarding" | "reminder"): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications || !(await areNotificationsOff())) return;

  try {
    // Save first: an ask that cannot be counted would come back each time.
    asksFile().write(JSON.stringify({ count: readAsks().count + 1, lastAt: Date.now() }));
    await ensureBackupChannel(Notifications);
    const { status } = await Notifications.requestPermissionsAsync();
    analytics.capture("notification_permission_prompted", {
      granted: status === "granted",
      source,
    });
  } catch (error) {
    logDevWarning("notifications:ask", error);
  }
}

/** Asks people who have notifications off, at most twice and at least 14 days apart. */
export async function remindAboutNotifications(): Promise<void> {
  const { count, lastAt } = readAsks();
  if (count >= MAX_ASKS || Date.now() - lastAt < REMINDER_WAIT_MS) return;
  await askForNotifications("reminder");
}

/** Opens the notification page of this app in the phone settings. */
export async function openNotificationSettings(): Promise<void> {
  try {
    if (Platform.OS === "android" && applicationId) {
      await Linking.sendIntent("android.settings.APP_NOTIFICATION_SETTINGS", [
        { key: "android.provider.extra.APP_PACKAGE", value: applicationId },
      ]);
    } else await Linking.openSettings();
  } catch (error) {
    logDevWarning("notifications:openSettings", error);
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
  return notifyBackupEnd("Backup saved", `${formatEntryCount(entryCount)}${sizeText}.`);
}

/**
 * Notifies the user when an archive import has completed.
 */
export function notifyBackupImportComplete(importedCount: number): Promise<void> {
  return notifyBackupEnd("Restore complete", `${formatEntryCount(importedCount)} restored.`);
}

/**
 * Notifies the user when an archive export or import operation fails.
 */
export function notifyBackupError(title: string, body: string): Promise<void> {
  return notifyBackupEnd(title, body);
}
