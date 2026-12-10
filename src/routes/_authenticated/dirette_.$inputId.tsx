import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

import { useAccess } from "@/components/account/access-context";
import { FormError } from "@/components/account/fields";
import { LiveInputDetail } from "@/components/dirette/live-input";
import { AgentBanner } from "@/components/streamplus";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { useNow } from "@/lib/freshness";
import { isAgentUnreachable } from "@/lib/inputs";
import { useLiveBoard } from "@/lib/live-data";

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

  if (board.isPending) return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  if (board.isError) return <FormError>{t(errorKey(board.error))}</FormError>;

  const input = board.data.inputs.find((item) => item.id === inputId);
  if (!input) return <FormError>{t("detail.notFound")}</FormError>;

  const hubName =
    board.data.hubs.find((hub) => hub.id === input.streamhub_id)?.name ?? t("live.hub.unknown");
  const unreachable = (agents.data ?? [])
    .filter((agent) => agent.streamhub_id === input.streamhub_id)
    .map((agent) => ({
      hubName,
      lastSeenAt: agent.last_seen_at ? new Date(agent.last_seen_at).getTime() : null,
    }))
    .filter((agent) => isAgentUnreachable(agent.lastSeenAt, now));

  return (
    <>
      <AgentBanner agents={unreachable} />
      <LiveInputDetail input={input} hubName={hubName} now={now} />
    </>
  );
}
