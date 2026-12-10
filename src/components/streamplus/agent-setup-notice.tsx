import { HardDriveDownload } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

export interface SetupHub {
  id: string;
  name: string;
}

/**
 * Shown while a StreamHub has no Agent yet. It is information, not an alarm. Owner and admin get
 * a link to the install procedure of each StreamHub (`action`); everyone else is told to ask them.
 */
export function AgentSetupNotice({
  hubs,
  action,
  className,
}: {
  hubs: SetupHub[];
  /** Link to the install procedure of one StreamHub; omit it for people who cannot install. */
  action?: ((hub: SetupHub) => ReactNode) | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  if (hubs.length === 0) return null;
  return (
    <div
      role="status"
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-card border border-info bg-surface p-4",
        className,
      )}
    >
      <HardDriveDownload aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-info" />
      <div className="min-w-0">
        <p className="text-base font-semibold">
          {t(action ? "agent.notInstalled" : "agent.notInstalled.askAdmin")}
        </p>
        <ul className="mt-1 grid gap-1 text-sm">
          {hubs.map((hub) => (
            <li
              key={hub.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-text-muted"
            >
              <span className="min-w-0 break-words">{hub.name}</span>
              {action ? action(hub) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
