import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useState } from "react";
import { analytics } from "@/config/analytics";
import { useProfile } from "@/modules/profile";
import type { RootStackParamList } from "@/navigation/types";
import { setSetting } from "@/services/db/settings";
import { reportError } from "@/shared/utils/devLog";
import { ONBOARDING_COMPLETED_KEY } from "@/theme/preferences";

type Navigation = NativeStackNavigationProp<RootStackParamList, "Welcome">;

type Step = "showcase" | "name";

export function useWelcomeAuth(navigation: Navigation) {
  const { setName } = useProfile();
  const [step, setStep] = useState<Step>("showcase");
  const [name, setNameInput] = useState("");

  const finishShowcase = () => setStep("name");

  const goBackStep = () => setStep("showcase");

  const saveName = () => {
    const fullName = name.trim().replace(/\s+/g, " ");
    if (!fullName) return;
    setName(fullName);
    analytics.capture("onboarding_completed");
    setSetting(ONBOARDING_COMPLETED_KEY, "1").catch((error) =>
      reportError("welcome:markDone", error)
    );
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.replace("Timeline");
  };

  return {
    step,
    name,
    setName: setNameInput,
    canContinue: name.trim().length > 0,
    finishShowcase,
    goBackStep,
    submitStep: saveName,
    openRestore: () => navigation.navigate("SettingsDataBackup"),
  };
}
