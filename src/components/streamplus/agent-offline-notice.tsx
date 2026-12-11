import { Unplug } from "lucide-react";

import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * The Agent of a StreamHub is not reporting: the sentence above controls that stay visible but
 * off. Icon and text, never colour alone.
 */
export function AgentOfflineNotice({ className }: { className?: string | undefined }) {
  const { t } = useI18n();
  return (
    <p
      role="status"
      data-agent-offline="notice"
      className={cn(
        "flex items-start gap-2 rounded-button border border-error px-3 py-2 text-sm font-semibold",
        className,
      )}
    >
      <Unplug aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-error" />
      <span>{t("agentOffline.notice")}</span>
    </p>
  );
}
