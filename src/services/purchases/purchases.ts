import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import Purchases, { type CustomerInfo, LOG_LEVEL } from "react-native-purchases";
import RevenueCatUI from "react-native-purchases-ui";
import { analytics } from "@/config/analytics";
import { APPLICATION_ID } from "@/utils/appInfo";
import { reportError } from "@/utils/devLog";

/** The RevenueCat entitlement that OpenLog+ grants. It must match the dashboard identifier. */
export const PLUS_ENTITLEMENT = "openlog_plus";

/**
 * Whether people can see and buy OpenLog+. It is off until Google Play verifies billing.
 * While it is off, only a phone where OpenLog+ is already active, such as with an access code,
 * shows its features.
 */
export const PLUS_ON_SALE: boolean = false;

// Public SDK keys are safe in the bundle. A build without a key runs with purchases off.
const configuredKey = Platform.select({
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
});

// A Test Store key gives OpenLog+ for free. Only OpenLog Dev may use one: the bundle must not be
// production, and the installed package must be the ".dev" one that app.config.js makes.
const isDevApp =
  process.env.EXPO_PUBLIC_APP_ENV !== "production" && APPLICATION_ID?.endsWith(".dev") === true;
const apiKey = configuredKey?.startsWith("test_") && !isDevApp ? undefined : configuredKey;

// The shape of an access code. It stops a typing mistake before it makes a RevenueCat customer.
const ACCESS_CODE = /^openlog(-[a-z0-9]{4}){3}$/;

/** `unknown` lasts until the first customer info arrives, and stays when this build has no key. */
export type PlusStatus = "unknown" | "active" | "inactive";

let configured = false;
let status: PlusStatus = "unknown";
const listeners = new Set<() => void>();

function setStatus(next: PlusStatus) {
  if (next === status) return;
  status = next;
  for (const listener of listeners) listener();
}

/** Stores the entitlement from RevenueCat and returns whether OpenLog+ is active. */
function applyCustomerInfo(info: CustomerInfo): boolean {
  const active = info.entitlements.active[PLUS_ENTITLEMENT] !== undefined;
  setStatus(active ? "active" : "inactive");
  return active;
}

/** Configures the SDK once per process. Returns false when this build has no key. */
export function configurePurchases(): boolean {
  if (configured) return true;
  if (!apiKey) return false;
  if (__DEV__) void Purchases.setLogLevel(LOG_LEVEL.DEBUG);
  // No app user ID: RevenueCat keeps an anonymous ID, so no account or personal data is needed.
  Purchases.configure({ apiKey });
  configured = true;
  // One SDK listener for the whole app. It also fires after a purchase, restore or renewal.
  Purchases.addCustomerInfoUpdateListener(applyCustomerInfo);
  Purchases.getCustomerInfo()
    .then(applyCustomerInfo)
    .then(leaveRevokedCode)
    .catch((error) => reportError("purchases:customerInfo", error));
  return true;
}

/** Returns whether this phone uses the ID of an access code, not its own anonymous ID. */
export async function usesAccessCode(): Promise<boolean> {
  return configurePurchases() && ACCESS_CODE.test(await Purchases.getAppUserID());
}

/**
 * Returns to an anonymous ID when the access code in use was revoked. Otherwise the next purchase
 * goes to the ID of the code, and opens OpenLog+ for everyone who has that code.
 */
async function leaveRevokedCode(): Promise<void> {
  if (!(await usesAccessCode())) return;
  if (applyCustomerInfo(await Purchases.getCustomerInfo())) return;
  // The cache can be old, so ask RevenueCat again. Offline this throws, and the ID stays.
  await Purchases.invalidateCustomerInfoCache();
  if (applyCustomerInfo(await Purchases.getCustomerInfo())) return;
  applyCustomerInfo(await Purchases.logOut());
}

/**
 * Asks RevenueCat if OpenLog+ is active, for work that runs without a screen. RevenueCat answers
 * from its cache when the phone is offline, and throws when it has no answer.
 */
export async function hasPlusAccess(): Promise<boolean> {
  if (!configurePurchases()) return false;
  return applyCustomerInfo(await Purchases.getCustomerInfo());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Live OpenLog+ status, shared by every screen. */
export function usePlusStatus(): PlusStatus {
  return useSyncExternalStore(subscribe, () => status);
}

/** Whether to show OpenLog+ and its features on this phone. */
export function usePlusVisible(): boolean {
  return usePlusStatus() === "active" || PLUS_ON_SALE;
}

/**
 * Shows the paywall unless OpenLog+ is already active. `source` names the place that asked,
 * so analytics can show which entry point leads to a purchase.
 * `unavailable` means this build has no RevenueCat key.
 * `onRestoreFailed` runs when Restore on the paywall ends without OpenLog+, because the paywall
 * itself shows no result.
 */
export async function unlockPlus({
  source,
  onRestoreFailed,
}: {
  source: "voice_note" | "dictation" | "entry_limit" | "home" | "settings" | "plus_settings";
  onRestoreFailed: (reason: "not_found" | "error") => void;
}): Promise<"unlocked" | "dismissed" | "unavailable"> {
  if (!configurePurchases()) return "unavailable";
  if (status === "active") return "unlocked";
  await leaveRevokedCode();
  analytics.capture("paywall_opened", { source });
  await RevenueCatUI.presentPaywallIfNeeded({
    requiredEntitlementIdentifier: PLUS_ENTITLEMENT,
    callbacks: {
      onRestoreCompleted: ({ customerInfo }) => {
        if (!applyCustomerInfo(customerInfo)) onRestoreFailed("not_found");
      },
      onRestoreError: ({ error }) => {
        reportError("purchases:paywallRestore", error);
        onRestoreFailed("error");
      },
    },
  });
  // A finished purchase does not prove access: the product must grant the plus entitlement.
  const unlocked = applyCustomerInfo(await Purchases.getCustomerInfo());
  analytics.capture(unlocked ? "paywall_unlocked" : "paywall_dismissed", { source });
  return unlocked ? "unlocked" : "dismissed";
}

/**
 * Opens OpenLog+ with an access code, for store reviewers who cannot buy it. The code is the ID of
 * a RevenueCat customer that has OpenLog+, so it can be revoked there without a new build.
 */
export async function redeemAccessCode(
  input: string
): Promise<"unlocked" | "invalid" | "unavailable"> {
  if (!configurePurchases()) return "unavailable";
  const code = input.trim().toLowerCase();
  if (!ACCESS_CODE.test(code)) return "invalid";
  // A login changes the customer ID, so a person who already has OpenLog+ must keep their own.
  if (applyCustomerInfo(await Purchases.getCustomerInfo())) return "unlocked";
  const { customerInfo } = await Purchases.logIn(code);
  if (applyCustomerInfo(customerInfo)) {
    // Never send the code itself: it opens OpenLog+ for anyone who reads it.
    analytics.capture("access_code_redeemed");
    return "unlocked";
  }
  // A later purchase must not go to the ID of a code that does not work.
  await Purchases.logOut();
  return "invalid";
}

/** Turns off OpenLog+ from an access code on this phone. The code still works afterwards. */
export async function removeAccessCode(): Promise<void> {
  if (!(await usesAccessCode())) return;
  try {
    applyCustomerInfo(await Purchases.logOut());
  } catch (error) {
    // Offline, RevenueCat changes to an anonymous ID first and then fails to load it.
    if (await usesAccessCode()) throw error;
    setStatus("inactive");
  }
}

/** Opens the RevenueCat Customer Center to manage or cancel the subscription. */
export async function managePlus(): Promise<void> {
  if (!configurePurchases()) return;
  await RevenueCatUI.presentCustomerCenter();
}
