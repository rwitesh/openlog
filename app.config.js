const { withAppBuildGradle } = require("expo/config-plugins");

// app.json stays the release ledger. With APP_VARIANT=development the build gets its own name and
// app ID, so it installs beside the store app and never touches that app's data.
const IS_DEV = process.env.APP_VARIANT === "development";

const RELEASE_BLOCK = /(buildTypes \{[\s\S]*?\n(\s*)release \{\n)/;

// RevenueCat closes a non-debuggable app that uses a Test Store key, and OpenLog Dev uses one.
function withDebuggableRelease(config) {
  return withAppBuildGradle(config, (modConfig) => {
    const { contents } = modConfig.modResults;
    if (contents.includes("debuggable true")) return modConfig;
    if (!RELEASE_BLOCK.test(contents)) {
      throw new Error("Cannot mark OpenLog Dev as debuggable: no release build type found.");
    }
    modConfig.modResults.contents = contents.replace(
      RELEASE_BLOCK,
      (_match, block, indent) => `${block}${indent}    debuggable true\n`
    );
    return modConfig;
  });
}

module.exports = ({ config }) => {
  if (!IS_DEV) return config;
  return withDebuggableRelease({
    ...config,
    name: "OpenLog Dev",
    scheme: "openlog-dev",
    android: { ...config.android, package: "share.openlog.mobile.dev" },
    ios: { ...config.ios, bundleIdentifier: "share.openlog.mobile.dev" },
  });
};
