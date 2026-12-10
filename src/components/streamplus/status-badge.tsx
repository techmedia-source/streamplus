import { CircleCheck, OctagonAlert, Radio, TriangleAlert, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useI18n, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";

import type { StreamStatus } from "./status";

const config: Record<StreamStatus, { icon: LucideIcon; label: MessageKey; tone: string }> = {
  onair: { icon: Radio, label: "status.onair", tone: "text-onair" },
  ready: { icon: CircleCheck, label: "status.ready", tone: "text-ready" },
  warn: { icon: TriangleAlert, label: "status.warn", tone: "text-warn" },
  error: { icon: OctagonAlert, label: "status.error", tone: "text-error" },
  offline: { icon: WifiOff, label: "status.offline", tone: "text-offline" },
};

export interface StatusBadgeProps {
  status: StreamStatus;
  /** Data older than 10 s: the badge keeps its icon and label but turns grey. */
  stale?: boolean | undefined;
  className?: string | undefined;
}

/** State as icon plus text. `offline` colours only the icon: the label uses text-muted. */
export function StatusBadge({ status, stale = false, className }: StatusBadgeProps) {
  const { t } = useI18n();
  const { icon: Icon, label, tone } = config[status];
  const grey = stale || status === "offline";
  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-bg px-2.5 text-xs font-semibold",
        grey ? "text-text-muted" : tone,
        className,
      )}
    >
      <Icon aria-hidden="true" className={cn("size-3.5", grey && "text-offline")} />
      {t(label)}
    </span>
  );
}
