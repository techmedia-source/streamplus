import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

import { Timecode } from "./timecode";

export interface OnAirPillProps {
  /** Elapsed time, already formatted as HH:MM:SS. */
  elapsed?: string | undefined;
  size?: "sm" | "md";
  /** The dot pulses every 2 s; the pulse stops when the device asks for reduced motion. */
  pulse?: boolean;
  className?: string | undefined;
}

export function OnAirPill({ elapsed, size = "md", pulse = true, className }: OnAirPillProps) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-2 rounded-full bg-onair-pill font-semibold tracking-wide text-on-onair uppercase",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-sm",
        className,
      )}
    >
      <span
        aria-hidden="true"
        data-testid="onair-dot"
        className={cn(
          "size-2 rounded-full bg-on-onair",
          pulse && "motion-safe:animate-onair-pulse",
        )}
      />
      {t("status.onair")}
      {elapsed ? <Timecode value={elapsed} className="font-medium" /> : null}
    </span>
  );
}
