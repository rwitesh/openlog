import { posthog } from "@/config/posthog";

type AnalyticsProperties = Record<string, string | number | boolean | null>;

export const analytics = {
  capture(event: string, properties?: AnalyticsProperties) {
    posthog?.capture(event, properties);
  },
  /** Adds the properties to every later event. */
  register(properties: AnalyticsProperties) {
    void posthog?.register(properties);
  },
  screen(name?: string) {
    if (name) posthog?.screen(name);
  },
};
