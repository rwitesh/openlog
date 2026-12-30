import { getInstallReferrerAsync } from "expo-application";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { analytics } from "@/config/analytics";
import { logDevWarning } from "@/utils/devLog";

const AD_CLICK_IDS = ["gclid", "gbraid", "wbraid"];

/** Keeps only the name and type of the source, because an ad click ID can identify a person. */
function parseInstallSource(referrer: string) {
  const params = new URLSearchParams(referrer);
  if (AD_CLICK_IDS.some((id) => params.has(id))) {
    return { install_source: "google-ads", install_medium: "cpc" };
  }
  return {
    install_source: params.get("utm_source") || "unknown",
    install_medium: params.get("utm_medium") || "unknown",
  };
}

/**
 * Adds the source of the install, such as "website" or "google-play", to every later event.
 * Google Play keeps the source for only 90 days, so the app reads it once. If the read fails, the
 * next launch tries again.
 */
export async function registerInstallSource(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    const readMarker = new File(Paths.document, "install-source-read");
    if (readMarker.exists) return;
    analytics.register(parseInstallSource(await getInstallReferrerAsync()));
    readMarker.create();
  } catch (error) {
    logDevWarning("analytics:registerInstallSource", error);
  }
}
