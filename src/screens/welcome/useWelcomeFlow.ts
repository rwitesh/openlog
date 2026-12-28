import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useRef, useState } from "react";
import { analytics } from "@/config/analytics";
import type { RootStackParamList } from "@/navigation/types";
import { setSetting } from "@/services/db/settings";
import { askForNotifications } from "@/services/notifications";
import { useProfile } from "@/services/profile/ProfileContext";
import { ONBOARDING_COMPLETED_KEY } from "@/theme/preferences";
import { reportError } from "@/utils/devLog";

type Navigation = NativeStackNavigationProp<RootStackParamList, "Welcome">;

type Step = "showcase" | "name";

export function useWelcomeFlow(navigation: Navigation) {
  const { setName } = useProfile();
  const [step, setStep] = useState<Step>("showcase");
  const [name, setNameInput] = useState("");

  const savedRef = useRef(false);

  const finishShowcase = () => setStep("name");

  const goBackStep = () => setStep("showcase");

  const saveName = async () => {
    const fullName = name.trim().replace(/\s+/g, " ");
    if (!fullName || savedRef.current) return;
    savedRef.current = true;
    setName(fullName);
    analytics.capture("onboarding_completed");
    setSetting(ONBOARDING_COMPLETED_KEY, "1").catch((error) =>
      reportError("welcome:markDone", error)
    );
    await askForNotifications("onboarding");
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
    submitStep: () => void saveName(),
    openRestore: () => navigation.navigate("SettingsDataBackup"),
  };
}
