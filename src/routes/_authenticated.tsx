import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { AccessProvider } from "@/components/account/access-context";
import { ActionButton, FormError } from "@/components/account/fields";
import {
  EnrollAuthenticatorScreen,
  OnboardingScreen,
  VerifyCodeScreen,
} from "@/components/account/gate-screens";
import { OrgSwitcher } from "@/components/account/org-switcher";
import { AppShell } from "@/components/shell/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { accessQueryOptions } from "@/lib/access";

// The one gate of the app. It runs in the browser, where the session lives: nobody reaches a
// section without signing in, belonging to an organization and, for owner and admin, entering
// the authenticator code. The database enforces the same rules on the data.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    return { userId: data.user.id, userEmail: data.user.email ?? "" };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { t } = useI18n();
  const { userId, userEmail } = Route.useRouteContext();
  const access = useQuery(accessQueryOptions(userId));

  if (access.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg text-sm text-text-muted">
        {t("gate.loading")}
      </div>
    );
  }
  if (access.isError) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-bg px-4 text-text">
        <FormError>{t("gate.error")}</FormError>
        <ActionButton tone="secondary" onClick={() => void access.refetch()}>
          {t("errorPage.retry")}
        </ActionButton>
      </div>
    );
  }

  const refresh = async () => {
    await access.refetch();
  };
  const { gate } = access.data;
  if (gate === "verify-code") return <VerifyCodeScreen email={userEmail} onDone={refresh} />;
  if (gate === "onboarding") return <OnboardingScreen email={userEmail} onDone={refresh} />;
  if (gate === "enroll-authenticator") {
    return <EnrollAuthenticatorScreen email={userEmail} onDone={refresh} />;
  }

  return (
    <AccessProvider state={access.data} email={userEmail}>
      <AppShell
        headerEnd={<OrgSwitcher />}
        role={access.data.current?.role}
        orgId={access.data.current?.orgId}
      >
        <Outlet />
      </AppShell>
    </AccessProvider>
  );
}
