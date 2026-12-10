import { TriangleAlert } from "lucide-react";

import { useI18n } from "@/i18n";
import {
  usePeakHold,
  VU_MAX_DB,
  VU_MIN_DB,
  VU_NOMINAL_DB,
  VU_PEAK_DB,
  vuFraction,
  vuZone,
} from "@/lib/audio-levels";
import { formatDb } from "@/lib/format";
import { cn } from "@/lib/utils";

const nominalWidth = vuFraction(VU_NOMINAL_DB) * 100;
const hotWidth = (vuFraction(VU_PEAK_DB) - vuFraction(VU_NOMINAL_DB)) * 100;
const peakWidth = 100 - nominalWidth - hotWidth;
const scaleMarks = [VU_MIN_DB, VU_NOMINAL_DB, VU_PEAK_DB, VU_MAX_DB];

export interface VuMeterProps {
  /** Levels in dBFS of a stereo pair. */
  left?: number;
  right?: number;
  /** Levels in dBFS, one per channel, when the source is not a plain stereo pair. */
  levels?: readonly number[] | undefined;
  stale?: boolean | undefined;
  className?: string | undefined;
}

/** Level meter, one bar per channel: nominal below -18 dBFS, hot up to -6, peak above. Peak held 1.5 s. */
export function VuMeter({ left, right, levels, stale = false, className }: VuMeterProps) {
  const values = levels ?? [left ?? VU_MIN_DB, right ?? VU_MIN_DB];
  const names = values.length === 2 ? ["L", "R"] : values.map((_, index) => String(index + 1));
  return (
    <div className={cn("grid gap-2", className)}>
      {values.map((level, index) => (
        <VuChannel key={index} channel={names[index] ?? ""} level={level} stale={stale} />
      ))}
      <div className="grid grid-cols-[1rem_minmax(0,1fr)_5.5rem] gap-2">
        <span />
        <div aria-hidden="true" className="relative h-4">
          {scaleMarks.map((mark) => (
            <span
              key={mark}
              className={cn(
                "absolute top-0 font-mono text-xs text-text-muted",
                mark === VU_MIN_DB ? "left-0" : mark === VU_MAX_DB ? "right-0" : "-translate-x-1/2",
              )}
              style={
                mark === VU_MIN_DB || mark === VU_MAX_DB
                  ? undefined
                  : { left: `${vuFraction(mark) * 100}%` }
              }
            >
              {mark}
            </span>
          ))}
        </div>
        <span />
      </div>
    </div>
  );
}

function VuChannel({ channel, level, stale }: { channel: string; level: number; stale: boolean }) {
  const { t, localeTag } = useI18n();
  const peak = usePeakHold(level);
  const zone = vuZone(peak);
  const silent = level <= VU_MIN_DB;
  const hidden = (1 - vuFraction(level)) * 100;

  return (
    <div className="grid grid-cols-[1rem_minmax(0,1fr)_5.5rem] items-center gap-2">
      <span className="text-xs font-semibold text-text-muted">{channel}</span>
      <div
        role="meter"
        aria-label={t("vu.aria", { channel })}
        aria-valuemin={VU_MIN_DB}
        aria-valuemax={VU_MAX_DB}
        aria-valuenow={Math.round(Math.max(VU_MIN_DB, level))}
        aria-valuetext={formatDb(level, localeTag)}
        className="relative h-3 overflow-hidden rounded-full border border-line-strong bg-bg"
      >
        <div
          className="absolute inset-0 flex"
          style={{ clipPath: `inset(0 ${hidden}% 0 0)` }}
          data-testid="vu-fill"
        >
          <span
            className={stale ? "bg-offline" : "bg-ready"}
            style={{ width: `${nominalWidth}%` }}
          />
          <span className={stale ? "bg-offline" : "bg-warn"} style={{ width: `${hotWidth}%` }} />
          <span className={stale ? "bg-offline" : "bg-error"} style={{ width: `${peakWidth}%` }} />
        </div>
        {/* Threshold ticks stay visible whatever the level. */}
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-px bg-line-strong"
          style={{ left: `${nominalWidth}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-px bg-line-strong"
          style={{ left: `${nominalWidth + hotWidth}%` }}
        />
        {silent ? null : (
          <span
            aria-hidden="true"
            data-testid="vu-peak"
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-text"
            style={{ left: `${vuFraction(peak) * 100}%` }}
          />
        )}
      </div>
      <span
        className={cn(
          "flex items-center justify-end gap-1 text-xs",
          stale || zone !== "peak" ? "text-text-muted" : "font-semibold text-error",
        )}
      >
        {zone === "peak" && !stale ? (
          <>
            <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="sr-only">{t("vu.peak")}</span>
          </>
        ) : null}
        {silent ? t("vu.silent") : formatDb(peak, localeTag)}
      </span>
    </div>
  );
}
