import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { useAccess } from "@/components/account/access-context";
import { FormError } from "@/components/account/fields";
import { HubNotices, useHubLinks } from "@/components/dirette/hub-notices";
import { LiveInputDetail } from "@/components/dirette/live-input";
import { useI18n } from "@/i18n";
import { hubDryRun } from "@/lib/commands";
import { errorKey } from "@/lib/errors";
import { useNow } from "@/lib/freshness";
import { useLiveBoard, type HubRow } from "@/lib/live-data";

export const Route = createFileRoute("/_authenticated/dirette_/$inputId")({
  head: () => ({
    meta: [
      { title: "Dettaglio ingresso · StreamPlus" },
      { name: "description", content: "Stato, qualità e collegamenti di un ingresso." },
      { property: "og:title", content: "Dettaglio ingresso · StreamPlus" },
      { property: "og:description", content: "Stato, qualità e collegamenti di un ingresso." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: InputDetailPage,
});

const EMPTY_HUBS: HubRow[] = [];

function InputDetailPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  return (
    <div className="mx-auto grid max-w-xl grid-cols-1 gap-4">
      <Link
        to="/dirette"
        className="focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("nav.live")}
      </Link>
      {current ? <Detail orgId={current.orgId} /> : <FormError>{t("err.generic")}</FormError>}
    </div>
  );
}

function Detail({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const { inputId } = Route.useParams();
  const now = useNow();
  const { board, agents } = useLiveBoard(orgId);
  const links = useHubLinks(board.data?.hubs ?? EMPTY_HUBS, agents.data, now);

  if (board.isPending) return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  if (board.isError) return <FormError>{t(errorKey(board.error))}</FormError>;

  const input = board.data.inputs.find((item) => item.id === inputId);
  if (!input) return <FormError>{t("detail.notFound")}</FormError>;

  const hub = board.data.hubs.find((item) => item.id === input.streamhub_id);

  return (
    <>
      <HubNotices hubs={hub ? [hub] : EMPTY_HUBS} links={links} now={now} />
      <LiveInputDetail
        input={input}
        link={links.get(input.streamhub_id)}
        hubName={hub?.name ?? t("live.hub.unknown")}
        dryRun={hubDryRun(agents.data ?? [], input.streamhub_id)}
        now={now}
      />
    </>
  );
}
