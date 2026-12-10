import { HardDriveDownload, Hourglass, KeyRound, ServerOff, Unplug } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n, type MessageKey } from "@/i18n";
import { formatClock } from "@/lib/format";
import type { StaleReason } from "@/lib/inputs";
import { cn } from "@/lib/utils";

const view: Record<StaleReason, { icon: LucideIcon; label: MessageKey }> = {
  agent_unreachable: { icon: ServerOff, label: "agent.unreachable" },
  agent_starting: { icon: Hourglass, label: "agent.starting" },
  hub_unreachable: { icon: Unplug, label: "hub.unreachable" },
  hub_auth_error: { icon: KeyRound, label: "hub.authError" },
  not_installed: { icon: HardDriveDownload, label: "agent.notInstalled" },
};

export interface StaleNoteProps {
  reason: StaleReason;
  /** Time of the last successful poll; null when there never was one. */
  updatedAt: number | null;
  /** Owner and admin install the Agent; everyone else is told to ask them. */
  canInstall?: boolean | undefined;
  /** Link to the install procedure, for owner and admin. */
  action?: ReactNode;
  size?: "xs" | "sm";
  className?: string | undefined;
}

/** Why the data of an input is grey, in words and with an icon, with the time of the last data. */
export function StaleNote({
  reason,
  updatedAt,
  canInstall = false,
  action,
  size = "xs",
  className,
}: StaleNoteProps) {
  const { t, localeTag } = useI18n();
  const { icon: Icon, label } = view[reason];
  const text =
    reason === "not_installed" && !canInstall ? t("agent.notInstalled.askAdmin") : t(label);
  return (
    <span
      data-stale="true"
      data-reason={reason}
      className={cn(
        "inline-flex min-w-0 items-start gap-1.5 text-text-muted",
        size === "xs" ? "text-xs" : "text-sm",
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn("mt-0.5 shrink-0 text-offline", size === "xs" ? "size-3.5" : "size-4")}
      />
      <span className="min-w-0 break-words">
        <span className="font-semibold">{text}</span>
        {updatedAt !== null ? (
          <>
            {" · "}
            <span className="tabular-nums">
              {t("live.lastData", { time: formatClock(updatedAt, localeTag) })}
            </span>
          </>
        ) : null}
        {action ? <span className="block">{action}</span> : null}
      </span>
    </span>
  );
}
