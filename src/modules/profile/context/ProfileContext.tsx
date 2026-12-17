import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  getUserName,
  setUserName as persistUserName,
  subscribeSettingsReplaced,
} from "@/services/db/settings";
import { useDebouncedCallback } from "@/shared/hooks/useDebouncedCallback";
import { reportError } from "@/shared/utils/devLog";

interface ProfileContextValue {
  name: string | null;
  setName: (name: string) => void;
}

const ProfileContext = createContext<ProfileContextValue>({
  name: null,
  setName: () => {},
});

interface ProfileProviderProps {
  children: ReactNode;
  initialName: string | null;
}

export function ProfileProvider({ children, initialName }: ProfileProviderProps) {
  const [name, setNameState] = useState<string | null>(initialName);

  const debouncedPersist = useDebouncedCallback((next: string) => {
    void persistUserName(next).catch((error) => {
      reportError("profile:persistName", error);
    });
  }, 400);

  useEffect(
    () =>
      subscribeSettingsReplaced(() => {
        // A name typed before the restore must not overwrite the restored one.
        debouncedPersist.cancel();
        void getUserName().then(setNameState, (error) => reportError("profile:reload", error));
      }),
    [debouncedPersist]
  );

  const setName = useCallback(
    (next: string) => {
      setNameState(next || null);
      debouncedPersist(next);
    },
    [debouncedPersist]
  );

  const value = useMemo(() => ({ name, setName }), [name, setName]);

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  return useContext(ProfileContext);
}
