import { CircleCheck, CircleDashed, LoaderCircle, Radio } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useI18n, type MessageKey } from "@/i18n";
import type { InputStage } from "@/lib/inputs";
import { cn } from "@/lib/utils";

import { OnAirPill } from "./on-air-pill";

export const stageView: Record<InputStage, { icon: LucideIcon; label: MessageKey; tone: string }> =
  {
    live: { icon: Radio, label: "stage.live", tone: "text-onair" },
    connected: { icon: CircleCheck, label: "stage.connected", tone: "text-ready" },
    connecting: { icon: LoaderCircle, label: "stage.connecting", tone: "text-info" },
    free: { icon: CircleDashed, label: "stage.free", tone: "text-text-muted" },
  };

export interface InputStageBadgeProps {
  stage: InputStage;
  /** The unit is disconnecting: same group as "connecting", different label. */
  leaving?: boolean | undefined;
  /** Data older than 10 s: the badge keeps icon and label but turns grey. */
  stale?: boolean | undefined;
  className?: string | undefined;
}

/** Where an input stands, always as icon plus text. Red is used only for "on air". */
export function InputStageBadge({
  stage,
  leaving = false,
  stale = false,
  className,
}: InputStageBadgeProps) {
  const { t } = useI18n();
  if (stage === "live" && !stale) return <OnAirPill size="sm" className={className} />;
  const { icon: Icon, label, tone } = stageView[stage];
  const grey = stale || stage === "free";
  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-bg px-2.5 text-xs font-semibold",
        grey ? "text-text-muted" : tone,
        className,
      )}
    >
      <Icon aria-hidden="true" className={cn("size-3.5", grey && "text-offline")} />
      {t(stage === "connecting" && leaving ? "stage.leaving" : label)}
    </span>
  );
}
