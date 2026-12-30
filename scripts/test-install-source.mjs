import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const phone = { referrer: "", registered: null };
globalThis.__phone = phone;

const stubs = new Map([
  [
    "expo-application",
    `const phone = globalThis.__phone;
    export const getInstallReferrerAsync = async () => phone.referrer;`,
  ],
  [
    "expo-file-system",
    `export const Paths = { document: "" };
    export class File {
      exists = false;
      create() {}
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
  Object.assign(phone, { referrer, registered: null });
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
