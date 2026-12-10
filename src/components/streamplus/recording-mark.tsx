import { CircleDot, OctagonAlert } from "lucide-react";

import { useI18n } from "@/i18n";
import type { RecordingState } from "@/lib/inputs";
import { cn } from "@/lib/utils";

/** Recording shown as icon plus text; nothing while the recorder is off. */
export function RecordingMark({
  state,
  stale = false,
  className,
}: {
  state: RecordingState;
  stale?: boolean | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  if (state === "off") return null;
  const failed = state === "error";
  const Icon = failed ? OctagonAlert : CircleDot;
  return (
    <span
      data-recording={state}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1 text-xs font-semibold",
        stale ? "text-text-muted" : failed ? "text-error" : "text-text",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {t(failed ? "recording.error" : "recording.on")}
    </span>
  );
}
