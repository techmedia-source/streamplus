import { CircleCheck, ClockAlert, LoaderCircle, OctagonAlert, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useI18n, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";

export type CommandState = "pending" | "success" | "error" | "timeout";

const config: Record<CommandState, { icon: LucideIcon; label: MessageKey; tone: string }> = {
  pending: { icon: LoaderCircle, label: "toast.pending", tone: "text-info" },
  success: { icon: CircleCheck, label: "toast.success", tone: "text-ready" },
  error: { icon: OctagonAlert, label: "toast.error", tone: "text-error" },
  timeout: { icon: ClockAlert, label: "toast.timeout", tone: "text-warn" },
};

export interface CommandToastProps {
  state: CommandState;
  /** The command, e.g. "Avvio diretta · IN 3". */
  command: string;
  detail?: string | undefined;
  onRetry?: (() => void) | undefined;
  onDismiss?: (() => void) | undefined;
  className?: string | undefined;
}

/** Outcome of a command written to the commands table: sent, done, failed or unanswered. */
export function CommandToast({
  state,
  command,
  detail,
  onRetry,
  onDismiss,
  className,
}: CommandToastProps) {
  const { t } = useI18n();
  const { icon: Icon, label, tone } = config[state];
  const failed = state === "error" || state === "timeout";

  return (
    <div
      role={failed ? "alert" : "status"}
      data-state={state}
      className={cn(
        "grid w-full max-w-md grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-card border border-line-strong bg-surface p-3 text-text",
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-5 shrink-0",
          tone,
          state === "pending" && "motion-safe:animate-spin",
        )}
      />
      <div className="min-w-0">
        <p className={cn("text-sm font-semibold", tone)}>{t(label)}</p>
        <p className="truncate text-sm">{command}</p>
        {detail ? <p className="mt-1 text-xs text-text-muted">{detail}</p> : null}
        {failed && onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="focus-ring mt-2 inline-flex min-h-11 cursor-pointer items-center rounded-button border border-line-strong px-4 text-sm font-semibold"
          >
            {t("toast.retry")}
          </button>
        ) : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("toast.dismiss")}
          className="focus-ring -m-1 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-button text-text-muted"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      ) : null}
    </div>
  );
}
