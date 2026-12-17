import { Alert, Platform, ToastAndroid } from "react-native";
import { reportError } from "@/shared/utils/devLog";
import { restorePlus, unlockPlus } from "./purchases";

const NO_PURCHASE_FOUND = "No OpenLog+ purchase was found for this Google account.";

/** Android holds an alert back until the paywall closes, so the result shows as a toast there. */
function showPaywallRestoreFailure(reason: "not_found" | "error") {
  const message =
    reason === "not_found"
      ? NO_PURCHASE_FOUND
      : "Couldn’t restore. Check your connection and try again.";
  if (Platform.OS === "android") ToastAndroid.show(message, ToastAndroid.LONG);
  else Alert.alert(message);
}

/** Shows the paywall and tells the person when it cannot open. Resolves true when OpenLog+ is active. */
export async function openPaywall(
  source: Parameters<typeof unlockPlus>[0]["source"]
): Promise<boolean> {
  try {
    const access = await unlockPlus({ source, onRestoreFailed: showPaywallRestoreFailure });
    if (access === "unavailable") {
      Alert.alert("OpenLog+ is not available", "This version of the app cannot make purchases.");
    }
    return access === "unlocked";
  } catch (error) {
    reportError("purchases:paywall", error);
    Alert.alert("Couldn’t open OpenLog+", "Check your connection and try again.");
    return false;
  }
}

export async function restorePurchases(): Promise<void> {
  try {
    const restored = await restorePlus();
    Alert.alert(
      restored ? "OpenLog+ restored" : "Nothing to restore",
      restored ? "Your purchase is active on this phone." : NO_PURCHASE_FOUND
    );
  } catch (error) {
    reportError("purchases:restore", error);
    Alert.alert("Couldn’t restore", "Check your connection and try again.");
  }
}
