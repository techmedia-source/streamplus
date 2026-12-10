import { useI18n, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";

export const SIGNAL_MAX = 5;

export type SignalQuality = "good" | "fair" | "poor" | "none";

export function signalQuality(level: number): SignalQuality {
  if (level >= 4) return "good";
  if (level >= 2) return "fair";
  if (level >= 1) return "poor";
  return "none";
}

const fill: Record<SignalQuality, string> = {
  good: "bg-ready",
  fair: "bg-warn",
  poor: "bg-error",
  none: "bg-offline",
};

const labelKeys: MessageKey[] = [
  "signal.0",
  "signal.1",
  "signal.2",
  "signal.3",
  "signal.4",
  "signal.5",
];

export interface SignalBarsProps {
  /** 0 to 5. */
  level: number;
  /** Shows the quality in words beside the bars. */
  showLabel?: boolean;
  stale?: boolean | undefined;
  className?: string | undefined;
}

export function SignalBars({
  level,
  showLabel = false,
  stale = false,
  className,
}: SignalBarsProps) {
  const { t } = useI18n();
  const clamped = Math.min(SIGNAL_MAX, Math.max(0, Math.round(level)));
  const quality = signalQuality(clamped);
  const label = t(labelKeys[clamped] ?? "signal.0");

  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span
        role="img"
        aria-label={t("signal.aria", { level: clamped, max: SIGNAL_MAX, quality: label })}
        className="inline-flex h-4 items-end gap-0.5"
      >
        {Array.from({ length: SIGNAL_MAX }, (_, index) => {
          const active = index < clamped;
          return (
            <span
              key={index}
              className={cn(
                "w-1 rounded-full",
                active ? (stale ? "bg-offline" : fill[quality]) : "border border-line-strong",
              )}
              style={{ height: `${((index + 1) / SIGNAL_MAX) * 100}%` }}
            />
          );
        })}
      </span>
      {showLabel ? <span className="text-xs text-text-muted">{label}</span> : null}
    </span>
  );
}
