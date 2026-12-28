const { withAppBuildGradle } = require("expo/config-plugins");

// app.json holds the store app and stays the release ledger. Only EXPO_PUBLIC_APP_ENV=production
// builds it. Any other value, or none, builds OpenLog Dev, which installs beside the store app.
const IS_PRODUCTION = process.env.EXPO_PUBLIC_APP_ENV === "production";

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
  // Uploads the source maps to PostHog. The build fails without HOG_PERSONAL_API_KEY, so OpenLog Dev
  // does not use it.
  if (IS_PRODUCTION) {
    // The MainActivity change is only for PostHog push notifications.
    const sourceMaps = ["posthog-react-native/expo", { patchMainActivityNewIntent: false }];
    return { ...config, plugins: [...config.plugins, sourceMaps] };
  }
  return withDebuggableRelease({
    ...config,
    name: `${config.name} Dev`,
    scheme: `${config.scheme}-dev`,
    android: { ...config.android, package: `${config.android.package}.dev` },
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.dev` },
  });
};
