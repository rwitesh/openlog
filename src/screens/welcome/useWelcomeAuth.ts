import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { analytics } from "@/config/analytics";
import { useProfile } from "@/modules/profile";
import type { RootStackParamList } from "@/navigation/types";
import {
  getUserName,
  ONBOARDING_COMPLETED_KEY,
  setSetting,
  subscribeSettingsReplaced,
} from "@/services/db/settings";
import { reportError } from "@/shared/utils";

type Navigation = NativeStackNavigationProp<RootStackParamList, "Welcome">;

export type Step = "showcase" | "name";

function markOnboardingDone() {
  setSetting(ONBOARDING_COMPLETED_KEY, "1").catch((error) =>
    reportError("welcome:markDone", error)
  );
}

/** Marks onboarding done and leaves the Welcome screen. */
export function completeOnboarding(navigation: Navigation) {
  markOnboardingDone();
  if (navigation.canGoBack()) navigation.goBack();
  else navigation.replace("Timeline");
}

export function useWelcomeAuth(navigation: Navigation) {
  const { setName } = useProfile();
  const [step, setStep] = useState<Step>("showcase");
  const [name, setNameInput] = useState("");

  // A restore started from Welcome brings back the profile, so onboarding is then complete.
  // A backup without a name still asks for one.
  useEffect(
    () =>
      subscribeSettingsReplaced(() => {
        void getUserName().then(
          (restoredName) => {
            if (!restoredName) {
              setStep("name");
              return;
            }
            markOnboardingDone();
            // The restore ran on a screen above Welcome, so going back would return to Welcome.
            navigation.reset({ index: 0, routes: [{ name: "Timeline" }] });
          },
          (error) => reportError("welcome:restoredName", error)
        );
      }),
    [navigation]
  );

  const finishShowcase = () => setStep("name");

  const goBackStep = () => setStep("showcase");

  const saveName = () => {
    const fullName = name.trim().replace(/\s+/g, " ");
    if (!fullName) return;
    setName(fullName);
    analytics.capture("onboarding_completed");
    completeOnboarding(navigation);
  };

  return {
    step,
    name,
    setName: setNameInput,
    canContinue: name.trim().length > 0,
    canGoBack: step === "name",
    finishShowcase,
    goBackStep,
    submitStep: step === "showcase" ? finishShowcase : saveName,
    exitToApp: () => completeOnboarding(navigation),
    openRestore: () => navigation.navigate("SettingsDataBackup"),
  };
}
