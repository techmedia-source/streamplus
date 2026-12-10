import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Hourglass } from "lucide-react";

import { useAccess } from "@/components/account/access-context";
import { FormError, Panel } from "@/components/account/fields";
import { useI18n } from "@/i18n";
import { useLiveBoard } from "@/lib/live-data";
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
  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
      <Link
        to="/dirette"
        className="focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("nav.live")}
      </Link>
      <h1 className="text-xl font-semibold">{t("setup.title")}</h1>
      {current && canInstallAgent(current.role) ? (
        <Placeholder orgId={current.orgId} />
      ) : (
        <FormError>{t("setup.notAllowed")}</FormError>
      )}
    </div>
  );
}

/** Stands in for the guided procedure until it is built. */
function Placeholder({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const { hubId } = Route.useParams();
  const { board } = useLiveBoard(orgId);

  if (board.isPending) return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  const hub = board.data?.hubs.find((item) => item.id === hubId);
  if (!hub) return <FormError>{t("setup.notFound")}</FormError>;

  return (
    <Panel title={hub.name}>
      <p className="flex items-start gap-3 text-base font-semibold">
        <Hourglass aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-info" />
        {t("setup.soon")}
      </p>
      <p className="text-sm text-text-muted">{t("setup.soon.body")}</p>
    </Panel>
  );
}
