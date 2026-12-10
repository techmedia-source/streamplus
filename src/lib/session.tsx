import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { supabase } from "@/integrations/supabase/client";

// Read before the sign-in library consumes the address: tells a password-recovery link apart.
const openedFromRecoveryLink =
  typeof window !== "undefined" && window.location.hash.includes("type=recovery");

interface SessionValue {
  session: Session | null;
  /** False until the saved session has been read. */
  ready: boolean;
  /** True when the page was opened from a password-recovery link. */
  recovery: boolean;
}

const SessionContext = createContext<SessionValue>({
  session: null,
  ready: false,
  recovery: false,
});

/** The app's single listener for sign-in and sign-out. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [value, setValue] = useState<SessionValue>({
    session: null,
    ready: false,
    recovery: openedFromRecoveryLink,
  });

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setValue((previous) => ({
        session,
        ready: true,
        recovery: previous.recovery || event === "PASSWORD_RECOVERY",
      }));
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  return useContext(SessionContext);
}

/** Signs out without leaving protected data behind or refetching it against a closed session. */
export function useSignOut() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await router.navigate({ to: "/auth", replace: true });
  };
}
