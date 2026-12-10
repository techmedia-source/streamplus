import { Bell, BellRing, Cable, Link2, Radio, Unplug } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useI18n } from "@/i18n";
import { formatClock } from "@/lib/format";
import { isStale, useNow } from "@/lib/freshness";
import { cn } from "@/lib/utils";

import { FreshnessIndicator } from "./freshness-indicator";
import { Timecode } from "./timecode";

export interface MasterStatusBarProps {
  orgName: string;
  hubName: string;
  onAir: number;
  connected: number;
  alarms: number;
  agentOnline: boolean;
  /** Time of the last update from the agent, in epoch milliseconds. */
  updatedAt: number;
  /** Fixed "now" for static displays; omitted, the bar ticks every second. */
  now?: number | undefined;
  className?: string | undefined;
}

function LiveBar(props: MasterStatusBarProps) {
  return <BarView {...props} now={useNow()} />;
}

/** Always-visible summary of the organisation's feeds, alarms and agent link. */
export function MasterStatusBar(props: MasterStatusBarProps) {
  if (props.now === undefined) return <LiveBar {...props} />;
  return <BarView {...props} now={props.now} />;
}

function BarView({
  orgName,
  hubName,
  onAir,
  connected,
  alarms,
  agentOnline,
  updatedAt,
  now,
  className,
}: MasterStatusBarProps & { now: number }) {
  const { t, localeTag } = useI18n();
  const stale = isStale(updatedAt, now);
  const AgentIcon = agentOnline ? Link2 : Unplug;

  return (
    <section
      aria-label={t("master.aria")}
      className={cn("@container border-b border-line bg-surface px-4 py-3 text-text", className)}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 @3xl:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{orgName}</p>
          <p className="truncate text-xs text-text-muted">{hubName}</p>
          <p
            className={cn(
              "mt-1 flex items-center gap-1.5 text-xs font-medium",
              agentOnline ? "text-ready" : "text-error",
            )}
          >
            <AgentIcon aria-hidden="true" className="size-3.5 shrink-0" />
            {t(agentOnline ? "master.agentOnline" : "master.agentOffline")}
          </p>
        </div>

        <div className="order-last col-span-2 grid grid-cols-3 gap-2 @3xl:order-none @3xl:col-span-1 @3xl:min-w-96">
          <Counter
            icon={Radio}
            tone="text-onair"
            value={onAir}
            label={t("master.onair")}
            stale={stale}
          />
          <Counter
            icon={Cable}
            tone="text-ready"
            value={connected}
            label={t("master.connected")}
            stale={stale}
          />
          <Counter
            icon={alarms > 0 ? BellRing : Bell}
            tone={alarms > 0 ? "text-warn" : "text-offline"}
            value={alarms}
            label={t("master.alarms")}
            stale={stale}
          />
        </div>

        <div className="flex flex-col items-end gap-1">
          <Timecode value={formatClock(now, localeTag)} className="text-base font-medium" />
          <FreshnessIndicator updatedAt={updatedAt} now={now} />
        </div>
      </div>
    </section>
  );
}

function Counter({
  icon: Icon,
  tone,
  value,
  label,
  stale,
}: {
  icon: LucideIcon;
  tone: string;
  value: number;
  label: string;
  stale: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-button border border-line bg-bg px-3 py-2">
      <Icon aria-hidden="true" className={cn("size-4 shrink-0", stale ? "text-offline" : tone)} />
      <div className="min-w-0">
        <p className={cn("text-lg leading-6 font-semibold", stale && "text-text-muted")}>{value}</p>
        <p className="truncate text-xs text-text-muted">{label}</p>
      </div>
    </div>
  );
}
