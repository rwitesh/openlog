import { Alert } from "react-native";
import { restorePlus, unlockPlus } from "@/services/purchases/purchases";
import { reportError } from "@/shared/utils/devLog";

/** Shows the paywall and tells the person when it cannot open. Resolves true when OpenLog+ is active. */
export async function openPaywall(source: "home" | "settings" | "plus_settings"): Promise<boolean> {
  try {
    const access = await unlockPlus({ source });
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
      restored
        ? "Your purchase is active on this phone."
        : "No OpenLog+ purchase was found for this Google account."
    );
  } catch (error) {
    reportError("purchases:restore", error);
    Alert.alert("Couldn’t restore", "Check your connection and try again.");
  }
}
