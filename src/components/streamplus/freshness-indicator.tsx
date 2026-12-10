import { ClockAlert, RefreshCw } from "lucide-react";

import { useI18n } from "@/i18n";
import { formatClock } from "@/lib/format";
import { isStale, useNow } from "@/lib/freshness";
import { cn } from "@/lib/utils";

export interface FreshnessIndicatorProps {
  /** Time of the last update, in epoch milliseconds. */
  updatedAt: number;
  /** Fixed "now" for static displays; omitted, the indicator ticks every second. */
  now?: number | undefined;
  className?: string | undefined;
}

function LiveNow({ children }: { children: (now: number) => React.ReactNode }) {
  return <>{children(useNow())}</>;
}

/** Fresh data shows its age; past 10 s it turns grey and shows the time of the last update. */
export function FreshnessIndicator({ updatedAt, now, className }: FreshnessIndicatorProps) {
  if (now === undefined) {
    return (
      <LiveNow>
        {(liveNow) => <FreshnessView updatedAt={updatedAt} now={liveNow} className={className} />}
      </LiveNow>
    );
  }
  return <FreshnessView updatedAt={updatedAt} now={now} className={className} />;
}

function FreshnessView({
  updatedAt,
  now,
  className,
}: {
  updatedAt: number;
  now: number;
  className?: string | undefined;
}) {
  const { t, localeTag } = useI18n();
  const stale = isStale(updatedAt, now);
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));

  return (
    <span
      data-stale={stale}
      className={cn(
        "inline-flex items-center gap-1.5 text-xs",
        stale ? "text-text-muted" : "text-text",
        className,
      )}
    >
      {stale ? (
        <ClockAlert aria-hidden="true" className="size-3.5 shrink-0 text-offline" />
      ) : (
        <RefreshCw aria-hidden="true" className="size-3.5 shrink-0 text-ready" />
      )}
      {stale
        ? t("freshness.stale", { time: formatClock(updatedAt, localeTag) })
        : seconds < 1
          ? t("freshness.now")
          : t("freshness.ago", { seconds })}
    </span>
  );
}
