import { CircleCheck, OctagonAlert, TriangleAlert } from "lucide-react";

import { useI18n } from "@/i18n";
import { formatBitrate, formatTimecode } from "@/lib/format";
import { isStale, useNow } from "@/lib/freshness";
import { cn } from "@/lib/utils";

import { FreshnessIndicator } from "./freshness-indicator";
import { OnAirPill } from "./on-air-pill";
import { SignalBars } from "./signal-bars";
import type { StreamStatus } from "./status";
import { StatusBadge } from "./status-badge";
import { Timecode } from "./timecode";

export interface InputCardProps {
  name: string;
  /** Device and place, e.g. "PRO460 · Milano". */
  source: string;
  /** Input label on the StreamHub, e.g. "IN 3". */
  slot: string;
  status: StreamStatus;
  /** Time on air or connected, in milliseconds. */
  elapsedMs?: number | undefined;
  /** 0 to 5. */
  signalLevel: number;
  bitrateKbps?: number | undefined;
  latencyMs?: number | undefined;
  /** Short explanation shown with warn and error states. */
  message?: string | undefined;
  updatedAt: number;
  /** Fixed "now" for static displays; omitted, the card ticks every second. */
  now?: number | undefined;
  selected?: boolean | undefined;
  onSelect?: (() => void) | undefined;
  className?: string | undefined;
}

function LiveCard(props: InputCardProps) {
  return <CardView {...props} now={useNow()} />;
}

export function InputCard(props: InputCardProps) {
  if (props.now === undefined) return <LiveCard {...props} />;
  return <CardView {...props} now={props.now} />;
}

function CardView({
  name,
  source,
  slot,
  status,
  elapsedMs,
  signalLevel,
  bitrateKbps,
  latencyMs,
  message,
  updatedAt,
  now,
  selected = false,
  onSelect,
  className,
}: InputCardProps & { now: number }) {
  const { t, localeTag } = useI18n();
  const stale = isStale(updatedAt, now);
  const timed = elapsedMs !== undefined && status !== "offline";
  const MessageIcon = status === "error" ? OctagonAlert : TriangleAlert;
  const metrics = [
    bitrateKbps === undefined ? null : formatBitrate(bitrateKbps, localeTag),
    latencyMs === undefined ? null : t("input.latency", { ms: latencyMs }),
  ].filter((value): value is string => value !== null);

  const body = (
    <>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md border border-line-strong px-1.5 font-mono text-xs text-text-muted">
            {slot}
          </span>
          {selected ? (
            <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-info">
              <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{t("input.selected")}</span>
            </span>
          ) : null}
        </div>
        {status === "onair" && !stale ? (
          <OnAirPill size="sm" />
        ) : (
          <StatusBadge status={status} stale={stale} />
        )}
      </div>
      <p className={cn("mt-3 line-clamp-2 text-base font-semibold", stale && "text-text-muted")}>
        {name}
      </p>
      <p className="truncate text-sm text-text-muted">{source}</p>

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
        <div className="min-w-0">
          <p className="text-xs text-text-muted">
            {timed
              ? t(status === "onair" ? "input.onAirSince" : "input.connectedSince")
              : t("input.noTime")}
          </p>
          <Timecode
            value={timed ? formatTimecode(elapsedMs) : "--:--:--"}
            className={cn("text-lg font-medium", (stale || !timed) && "text-text-muted")}
          />
        </div>
        <div className="flex flex-col items-end gap-1">
          <SignalBars level={signalLevel} showLabel stale={stale} />
          {metrics.length > 0 ? (
            <p className="text-xs text-text-muted">{metrics.join(" · ")}</p>
          ) : null}
        </div>
      </div>

      {message && (status === "warn" || status === "error") ? (
        <p
          className={cn(
            "mt-3 flex items-center gap-1.5 text-sm font-medium",
            stale ? "text-text-muted" : status === "error" ? "text-error" : "text-warn",
          )}
        >
          <MessageIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{message}</span>
        </p>
      ) : null}

      <div className="mt-3 border-t border-line pt-3">
        <FreshnessIndicator updatedAt={updatedAt} now={now} />
      </div>
    </>
  );

  const cardClass = cn(
    "block w-full rounded-card border bg-surface p-4 text-left text-text",
    selected ? "border-info outline-1 -outline-offset-2 outline-info" : "border-line",
    className,
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        data-stale={stale}
        className={cn(cardClass, "focus-ring cursor-pointer hover:border-line-strong")}
      >
        {body}
      </button>
    );
  }
  return (
    <div data-stale={stale} className={cardClass}>
      {body}
    </div>
  );
}
