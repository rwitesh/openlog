import { getRecordingPermissionsAsync } from "expo-audio";
import { getForegroundPermissionsAsync } from "expo-location";
import { AppState } from "react-native";
import { analytics } from "@/config/analytics";
import { areNotificationsOff } from "@/services/notifications";
import { logDevWarning } from "@/shared/utils/devLog";

async function registerPermissions(): Promise<void> {
  try {
    const [notificationsOff, microphone, location] = await Promise.all([
      areNotificationsOff(),
      getRecordingPermissionsAsync(),
      getForegroundPermissionsAsync(),
    ]);
    analytics.register({
      notifications_allowed: !notificationsOff,
      microphone_allowed: microphone.granted,
      location_allowed: location.granted,
    });
  } catch (error) {
    logDevWarning("analytics:registerPermissions", error);
  }
}

/**
 * Adds the allowed permissions to every event. A system dialog or a visit to the phone settings
 * makes the app active again, so each change is read then. Returns a function that stops this.
 */
export function watchPermissions(): () => void {
  void registerPermissions();
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") void registerPermissions();
  });
  return () => subscription.remove();
}
