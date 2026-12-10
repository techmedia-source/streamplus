import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";

import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { accessKey, type AccessProfile, type AccessState } from "@/lib/access";
import { useTheme } from "@/lib/theme";

interface AccessValue extends AccessState {
  email: string;
  /** Reads memberships, profile and authenticator state again. */
  refresh: () => Promise<void>;
  /** Saves profile fields and updates what the app shows at once. */
  saveProfile: (
    changes: Partial<{ display_name: string; last_organization_id: string }>,
  ) => Promise<void>;
}

const AccessContext = createContext<AccessValue | null>(null);

export function AccessProvider({
  state,
  email,
  children,
}: {
  state: AccessState;
  email: string;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const { userId } = state;

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: accessKey(userId) }),
    [queryClient, userId],
  );

  const saveProfile = useCallback<AccessValue["saveProfile"]>(
    async (changes) => {
      const { error } = await supabase.from("profiles").update(changes).eq("id", userId);
      if (error) throw error;
      await refresh();
    },
    [userId, refresh],
  );

  const value = useMemo(
    () => ({ ...state, email, refresh, saveProfile }),
    [state, email, refresh, saveProfile],
  );

  return (
    <AccessContext.Provider value={value}>
      <PreferencesSync userId={userId} profile={state.profile} />
      {children}
    </AccessContext.Provider>
  );
}

export function useAccess(): AccessValue {
  const value = useContext(AccessContext);
  if (!value) throw new Error("useAccess must be used inside the signed-in area");
  return value;
}

/**
 * Language and theme follow the person: the saved choice is applied once on arrival, and any
 * later change on this device is saved back to the profile.
 */
function PreferencesSync({ userId, profile }: { userId: string; profile: AccessProfile | null }) {
  const { locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const applied = useRef(false);
  const saved = useRef<{ locale: string; theme: string } | null>(null);

  useEffect(() => {
    if (!profile || applied.current) return;
    applied.current = true;
    saved.current = { locale: profile.locale, theme: profile.theme };
    setLocale(profile.locale);
    setTheme(profile.theme);
  }, [profile, setLocale, setTheme]);

  useEffect(() => {
    const last = saved.current;
    if (!last || (last.locale === locale && last.theme === theme)) return;
    saved.current = { locale, theme };
    void supabase.from("profiles").update({ locale, theme }).eq("id", userId);
  }, [locale, theme, userId]);

  return null;
}
