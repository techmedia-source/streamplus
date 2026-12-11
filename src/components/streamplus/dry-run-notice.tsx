import { FlaskConical } from "lucide-react";

import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * The Agent of a StreamHub runs in test mode. `label`: the short tag beside the StreamHub.
 * `notice`: the sentence above controls that stay visible but off. Icon and text, never colour
 * alone.
 */
export function DryRunNotice({
  variant = "notice",
  className,
}: {
  variant?: "label" | "notice" | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  if (variant === "label") {
    return (
      <span
        data-dry-run="label"
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-warn px-3 py-1 text-xs font-semibold",
          className,
        )}
      >
        <FlaskConical aria-hidden="true" className="size-3.5 shrink-0 text-warn" />
        {t("dryRun.label")}
      </span>
    );
  }
  return (
    <p
      role="status"
      data-dry-run="notice"
      className={cn(
        "flex items-start gap-2 rounded-button border border-warn px-3 py-2 text-sm font-semibold",
        className,
      )}
    >
      <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
      <span>{t("dryRun.notice")}</span>
    </p>
  );
}
