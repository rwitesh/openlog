import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

const DAY_MS = 24 * 60 * 60 * 1000;
const phone = { asks: null, writeFails: false, status: "denied" };
const seen = { dialogs: 0 };
globalThis.__phone = phone;
globalThis.require = () => ({
  setNotificationHandler() {},
  getPermissionsAsync: async () => ({ status: phone.status }),
  requestPermissionsAsync: async () => {
    seen.dialogs++;
    return { status: phone.status };
  },
});

const fakes = {
  "expo-file-system": `
    const phone = globalThis.__phone;
    export const Paths = { document: "" };
    export class File {
      get exists() { return phone.asks !== null; }
      textSync() { return phone.asks; }
      write(text) {
        if (phone.writeFails) throw new Error("The phone is full");
        phone.asks = text;
      }
    }`,
  "expo-application": "export const applicationId = null;",
  "react-native": `
    export const Platform = { OS: "ios" };
    export const Linking = {};`,
  "@/config/analytics": "export const analytics = { capture() {} };",
  "@/shared/utils/devLog": "export function logDevWarning() {}",
  "@/shared/utils/format":
    "export const formatBytes = String; export const formatEntryCount = String;",
};
const hooks = `
const fakes = ${JSON.stringify(fakes)};
export async function resolve(specifier, context, next) {
  if (specifier in fakes) return { url: "fake:" + specifier, shortCircuit: true };
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (url.startsWith("fake:")) return { format: "module", source: fakes[url.slice(5)], shortCircuit: true };
  return next(url, context);
}`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);

const { askForNotifications, remindAboutNotifications } = await import(
  "../src/services/notifications/notifications.ts"
);

test.beforeEach((t) => {
  Object.assign(phone, { asks: null, writeFails: false, status: "denied" });
  seen.dialogs = 0;
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 28) });
});

test("a refusal in onboarding gets one reminder after 14 days, then none", async (t) => {
  await askForNotifications("onboarding");
  assert.equal(seen.dialogs, 1);
  await remindAboutNotifications();
  t.mock.timers.tick(13 * DAY_MS);
  await remindAboutNotifications();
  assert.equal(seen.dialogs, 1);

  t.mock.timers.tick(DAY_MS);
  await remindAboutNotifications();
  assert.equal(seen.dialogs, 2);

  t.mock.timers.tick(365 * DAY_MS);
  await remindAboutNotifications();
  assert.equal(seen.dialogs, 2);
});

test("a person from an older version is asked now and once more after 14 days", async (t) => {
  await remindAboutNotifications();
  await remindAboutNotifications();
  assert.equal(seen.dialogs, 1);
  t.mock.timers.tick(14 * DAY_MS);
  await remindAboutNotifications();
  assert.equal(seen.dialogs, 2);
});

test("nobody is asked when notifications are on or the ask cannot be saved", async () => {
  phone.status = "granted";
  await remindAboutNotifications();
  phone.status = "denied";
  phone.writeFails = true;
  await remindAboutNotifications();
  assert.equal(seen.dialogs, 0);
});
