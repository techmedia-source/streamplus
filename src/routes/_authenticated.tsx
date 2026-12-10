import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";

import { AccessProvider } from "@/components/account/access-context";
import { ActionButton, FormError } from "@/components/account/fields";
import {
  EnrollAuthenticatorScreen,
  OnboardingScreen,
  VerifyCodeScreen,
} from "@/components/account/gate-screens";
import { OrgSwitcher } from "@/components/account/org-switcher";
import {
  SuspendedMemberScreen,
  SuspendedOwnerPanel,
} from "@/components/account/suspended-screens";
import { AppShell } from "@/components/shell/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/i18n";
import { accessQueryOptions } from "@/lib/access";
import { alertBadge, untakenAlertCount } from "@/lib/alerts";
import { useAlerts, useAlertsRealtime } from "@/lib/alerts-data";
import { isOpenWhileSuspended, suspensionView } from "@/lib/org-deletion";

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
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  // Open alerts of the organization in use, for the number on the Alarms tab. Nothing is read
  // before the gate is passed or while the organization is suspended for this person.
  const member = access.data?.gate === "ready" ? access.data.current : null;
  const alertsOrg =
    member && suspensionView(member.role, member.deleteAfter) === "active" ? member.orgId : undefined;
  const alerts = useAlerts(alertsOrg);
  useAlertsRealtime(alertsOrg);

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

  // A suspended organization: owners get the notice, the log export and the way back; every
  // other member only "contact the owner". The database refuses the rest anyway.
  const current = access.data.current;
  const suspension = suspensionView(current?.role, current?.deleteAfter);
  if (suspension === "member") {
    return (
      <AccessProvider state={access.data} email={userEmail}>
        <SuspendedMemberScreen />
      </AccessProvider>
    );
  }

  return (
    <AccessProvider state={access.data} email={userEmail}>
      <AppShell
        headerEnd={<OrgSwitcher />}
        role={current?.role}
        orgId={suspension === "owner" ? undefined : current?.orgId}
        alarmBadge={alertBadge(untakenAlertCount(alerts.data))}
      >
        {suspension === "owner" && !isOpenWhileSuspended(pathname) ? (
          <SuspendedOwnerPanel />
        ) : (
          <Outlet />
        )}
      </AppShell>
    </AccessProvider>
  );
}
