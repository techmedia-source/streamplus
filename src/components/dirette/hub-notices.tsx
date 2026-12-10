import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useMemo } from "react";

import { useAccess } from "@/components/account/access-context";
import { AgentBanner, AgentSetupNotice } from "@/components/streamplus";
import { useI18n } from "@/i18n";
import { agentOfHub, hubLink, isAgentUnreachable, type HubLink } from "@/lib/inputs";
import type { AgentRow, HubRow } from "@/lib/live-data";
import { canInstallAgent } from "@/lib/roles";

/** How the data of each StreamHub reaches the app right now, by StreamHub id. */
export function useHubLinks(
  hubs: readonly HubRow[],
  agents: readonly AgentRow[] | undefined,
  now: number,
): Map<string, HubLink> {
  return useMemo(
    () => new Map(hubs.map((hub) => [hub.id, hubLink(agentOfHub(agents ?? [], hub.id), now)])),
    [hubs, agents, now],
  );
}

/** Whether the signed-in person installs Agents (owner, admin). */
export function useCanInstallAgent(): boolean {
  return canInstallAgent(useAccess().current?.role);
}

/** Link to the install procedure of one StreamHub, for owner and admin. */
export function InstallLink({ hubId }: { hubId: string }) {
  const { t } = useI18n();
  return (
    <Link
      to="/altro/streamhub/$hubId/installazione"
      params={{ hubId }}
      className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-button text-sm font-semibold text-info underline underline-offset-4"
    >
      {t("agent.notInstalled.open")}
      <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
    </Link>
  );
}

/**
 * Notices above the inputs: the alarm for Agents silent for more than 15 seconds, and the
 * information that a StreamHub has no Agent yet (with the install link for owner and admin).
 */
export function HubNotices({
  hubs,
  links,
  now,
}: {
  hubs: readonly HubRow[];
  links: ReadonlyMap<string, HubLink>;
  now: number;
}) {
  const canInstall = useCanInstallAgent();
  const silent = hubs.flatMap((hub) => {
    const lastSeenAt = links.get(hub.id)?.lastSeenAt ?? null;
    return lastSeenAt !== null && isAgentUnreachable(lastSeenAt, now)
      ? [{ hubName: hub.name, lastSeenAt }]
      : [];
  });
  const toInstall = hubs
    .filter((hub) => links.get(hub.id)?.state === "not_installed")
    .map((hub) => ({ id: hub.id, name: hub.name }));
  return (
    <>
      <AgentBanner agents={silent} />
      <AgentSetupNotice
        hubs={toInstall}
        action={canInstall ? (hub) => <InstallLink hubId={hub.id} /> : undefined}
      />
    </>
  );
}
