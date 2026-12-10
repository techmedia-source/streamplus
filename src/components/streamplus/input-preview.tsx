import { useI18n } from "@/i18n";
import type { InputStage } from "@/lib/inputs";
import { cn } from "@/lib/utils";

import { stageView } from "./input-stage-badge";

export interface InputPreviewProps {
  /** Address of the current preview image; null shows the placeholder. */
  src: string | null;
  name: string;
  stage: InputStage;
  leaving?: boolean | undefined;
  stale?: boolean | undefined;
  className?: string | undefined;
}

/** 16:9 preview of an input. Without a recent image: a placeholder with the state as icon and text. */
export function InputPreview({
  src,
  name,
  stage,
  leaving = false,
  stale = false,
  className,
}: InputPreviewProps) {
  const { t } = useI18n();
  const { icon: Icon, label } = stageView[stage];
  return (
    <div
      data-preview={src ? "image" : "placeholder"}
      className={cn(
        "relative aspect-video w-full overflow-hidden rounded-button border border-line bg-bg",
        className,
      )}
    >
      {src ? (
        <img
          src={src}
          alt={t("preview.alt", { name })}
          width={320}
          height={180}
          className={cn("size-full object-cover", stale && "opacity-50 grayscale")}
        />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 px-1 text-center text-text-muted">
          <Icon aria-hidden="true" className="size-5 shrink-0 text-offline" />
          <span className="max-w-full truncate text-xs font-medium">
            {t(stage === "connecting" && leaving ? "stage.leaving" : label)}
          </span>
        </div>
      )}
    </div>
  );
}
