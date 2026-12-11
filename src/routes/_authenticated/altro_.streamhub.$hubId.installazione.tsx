import { createFileRoute } from "@tanstack/react-router";

import { useAccess } from "@/components/account/access-context";
import { AgentInstall } from "@/components/impostazioni/agent-install";
import { SettingsFrame } from "@/components/impostazioni/settings-frame";
import { useI18n } from "@/i18n";
import { canInstallAgent } from "@/lib/roles";

export const Route = createFileRoute("/_authenticated/altro_/streamhub/$hubId/installazione")({
  head: () => ({
    meta: [
      { title: "Installazione dell'Agent · StreamPlus" },
      { name: "description", content: "Procedura guidata per installare l'Agent di uno StreamHub." },
      { property: "og:title", content: "Installazione dell'Agent · StreamPlus" },
      {
        property: "og:description",
        content: "Procedura guidata per installare l'Agent di uno StreamHub.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AgentSetupPage,
});

function AgentSetupPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const { hubId } = Route.useParams();
  const allowed = !!current && canInstallAgent(current.role);
  return (
    <SettingsFrame back="hubs" title={t("setup.title")} allowed={allowed}>
      {current ? <AgentInstall key={`${current.orgId}-${hubId}`} orgId={current.orgId} hubId={hubId} /> : null}
    </SettingsFrame>
  );
}
