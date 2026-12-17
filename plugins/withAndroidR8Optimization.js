const {
  createRunOncePlugin,
  withAppBuildGradle,
  withGradleProperties,
} = require("expo/config-plugins");

const TEMPLATE_RULES = 'getDefaultProguardFile("proguard-android.txt")';
const OPTIMIZED_RULES = 'getDefaultProguardFile("proguard-android-optimize.txt")';
const RESOURCE_SHRINKING_KEY = "android.r8.optimizedResourceShrinking";

/**
 * Turns on R8 code optimization and optimized resource shrinking. The Expo template uses
 * proguard-android.txt, which contains -dontoptimize, and expo-build-properties cannot change it.
 */
const withAndroidR8Optimization = (config) => {
  config = withAppBuildGradle(config, (modConfig) => {
    const { contents } = modConfig.modResults;
    if (contents.includes(OPTIMIZED_RULES)) return modConfig;
    if (!contents.includes(TEMPLATE_RULES)) {
      throw new Error(
        "Cannot turn on R8 optimization: android/app/build.gradle does not use proguard-android.txt."
      );
    }
    modConfig.modResults.contents = contents.replace(TEMPLATE_RULES, OPTIMIZED_RULES);
    return modConfig;
  });

  return withGradleProperties(config, (modConfig) => {
    modConfig.modResults = modConfig.modResults.filter(
      (item) => item.type !== "property" || item.key !== RESOURCE_SHRINKING_KEY
    );
    modConfig.modResults.push({ type: "property", key: RESOURCE_SHRINKING_KEY, value: "true" });
    return modConfig;
  });
};

module.exports = createRunOncePlugin(
  withAndroidR8Optimization,
  "openlog-android-r8-optimization",
  "1.0.0"
);
