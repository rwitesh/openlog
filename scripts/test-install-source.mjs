import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const phone = { referrer: "", alreadyRead: false, playFails: false, registered: null };
globalThis.__phone = phone;

const stubs = new Map([
  [
    "expo-application",
    `const phone = globalThis.__phone;
    export const getInstallReferrerAsync = async () => {
      if (phone.playFails) throw new Error("Google Play is not available");
      return phone.referrer;
    };`,
  ],
  [
    "expo-file-system",
    `const phone = globalThis.__phone;
    export const Paths = { document: "" };
    export class File {
      get exists() { return phone.alreadyRead; }
      create() { phone.alreadyRead = true; }
    }`,
  ],
  ["react-native", 'export const Platform = { OS: "android" };'],
  [
    "@/config/analytics",
    `export const analytics = {
      register(properties) { globalThis.__phone.registered = properties; },
    };`,
  ],
  ["@/utils/devLog", "export const logDevWarning = () => {};"],
]);

registerHooks({
  resolve: (specifier, context, nextResolve) =>
    stubs.has(specifier)
      ? {
          url: `data:text/javascript,${encodeURIComponent(stubs.get(specifier))}`,
          shortCircuit: true,
        }
      : nextResolve(specifier, context),
});

const { registerInstallSource } = await import("../src/services/analytics/installSource.ts");

async function sourceOnFirstLaunch(referrer) {
  Object.assign(phone, { referrer, alreadyRead: false, playFails: false, registered: null });
  await registerInstallSource();
  return phone.registered;
}

test("a tagged link gives its source and medium", async () => {
  assert.deepEqual(await sourceOnFirstLaunch("utm_source=website&utm_medium=link"), {
    install_source: "website",
    install_medium: "link",
  });
});

test("an ad click gives a source without its click ID", async () => {
  assert.deepEqual(await sourceOnFirstLaunch("gclid=secret-click&utm_source=(not%20set)"), {
    install_source: "google-ads",
    install_medium: "cpc",
  });
});

test("an empty referrer is unknown", async () => {
  assert.deepEqual(await sourceOnFirstLaunch(""), {
    install_source: "unknown",
    install_medium: "unknown",
  });
});

test("the source is read only once", async () => {
  await sourceOnFirstLaunch("utm_source=website&utm_medium=link");
  phone.registered = null;
  await registerInstallSource();
  assert.equal(phone.registered, null);
});

test("a failed read is tried again on the next launch", async () => {
  Object.assign(phone, { alreadyRead: false, playFails: true, registered: null });
  await registerInstallSource();
  assert.equal(phone.registered, null);

  phone.playFails = false;
  await registerInstallSource();
  assert.equal(phone.registered.install_source, "website");
});
