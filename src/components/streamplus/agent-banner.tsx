import { ServerOff } from "lucide-react";

import { useI18n } from "@/i18n";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface UnreachableAgent {
  hubName: string;
  /** Last report of the Agent in epoch milliseconds; null when it never reported. */
  lastSeenAt: number | null;
}

/** Alarm shown on top when an Agent has not reported for more than 15 seconds. */
export function AgentBanner({
  agents,
  className,
}: {
  agents: UnreachableAgent[];
  className?: string | undefined;
}) {
  const { t, localeTag } = useI18n();
  if (agents.length === 0) return null;
  return (
    <div
      role="alert"
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-card bg-error p-4 text-on-error",
        className,
      )}
    >
      <ServerOff aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">
        <p className="text-base font-semibold">{t("agent.unreachable")}</p>
        <ul className="mt-1 grid gap-0.5 text-sm tabular-nums">
          {agents.map((agent) => (
            <li key={agent.hubName} className="break-words">
              {agent.lastSeenAt === null
                ? t("agent.neverSeen", { hub: agent.hubName })
                : t("agent.lastSeen", {
                    hub: agent.hubName,
                    time: formatClock(agent.lastSeenAt, localeTag),
                  })}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-sm">{t("agent.unreachable.body")}</p>
      </div>
    </div>
  );
}
