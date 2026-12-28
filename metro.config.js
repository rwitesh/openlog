const { getPostHogExpoConfig } = require("posthog-react-native/metro");

// Marks each bundle with an ID, so that PostHog can find the source map of an error.
module.exports = getPostHogExpoConfig(__dirname);
