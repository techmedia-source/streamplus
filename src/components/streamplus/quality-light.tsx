import { useI18n, type MessageKey } from "@/i18n";
import type { Quality } from "@/lib/quality";
import { cn } from "@/lib/utils";

const lamps: { quality: Quality; on: string }[] = [
  { quality: "bad", on: "bg-error" },
  { quality: "warn", on: "bg-warn" },
  { quality: "good", on: "bg-ready" },
];

const labels: Record<Quality, MessageKey> = {
  good: "quality.good",
  warn: "quality.warn",
  bad: "quality.bad",
};

export interface QualityLightProps {
  /** null when there is no stream to grade. */
  quality: Quality | null;
  stale?: boolean | undefined;
  className?: string | undefined;
}

/**
 * Three-lamp quality light with its label. The lit lamp also differs by position (scarce on the
 * left, good on the right), so the grade never depends on colour alone.
 */
export function QualityLight({ quality, stale = false, className }: QualityLightProps) {
  const { t } = useI18n();
  const off = stale || quality === null;
  return (
    <span
      data-quality={quality ?? "none"}
      className={cn(
        "inline-flex min-w-0 items-center gap-2 text-xs font-medium",
        off ? "text-text-muted" : "text-text",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-bg px-1.5 py-1"
      >
        {lamps.map((lamp) => {
          const lit = lamp.quality === quality;
          return (
            <span
              key={lamp.quality}
              className={cn(
                "rounded-full",
                lit ? "size-2.5" : "size-1.5",
                lit ? (stale ? "bg-offline" : lamp.on) : "bg-line-strong",
              )}
            />
          );
        })}
      </span>
      <span className="truncate">{t(quality ? labels[quality] : "quality.none")}</span>
    </span>
  );
}
