import { CircleCheck, Hand, LoaderCircle, TriangleAlert, UserCheck, X } from "lucide-react";

import { useI18n } from "@/i18n";
import type { AlertStatus } from "@/lib/alerts";
import { cn } from "@/lib/utils";

export interface AlertCardProps {
  /** What happened, in words. */
  title: string;
  /** Input and StreamHub the alert is about, as they were named then. */
  subject?: string | null | undefined;
  /** Numbers behind the alert, e.g. "Perdita 6,2% da 12 s". */
  detail?: string | null | undefined;
  /** When it opened, already formatted. */
  openedAt: string;
  status: AlertStatus;
  /** Who said "Ci penso io", and when. */
  takenBy?: string | null | undefined;
  takenAt?: string | null | undefined;
  resolvedAt?: string | null | undefined;
  /** Who closed it by hand; empty when the condition ended by itself. */
  closedBy?: string | null | undefined;
  /** Missing when the alert is closed, already taken, or the person may not take it. */
  onTake?: (() => void) | undefined;
  pending?: boolean | undefined;
  /** Closing by hand; missing when the alert is closed or the role may not close it. */
  onClose?: (() => void) | undefined;
  closing?: boolean | undefined;
  className?: string | undefined;
}

const STATUS = {
  open: { icon: TriangleAlert, label: "alert.status.open", tone: "text-error", border: "border-error" },
  taken: { icon: UserCheck, label: "alert.status.taken", tone: "text-info", border: "border-line-strong" },
  resolved: { icon: CircleCheck, label: "alert.status.resolved", tone: "text-ready", border: "border-line" },
} as const;

/**
 * One alert. "Ci penso io" leaves it open with the name of who took it; it closes when the
 * condition ends or by hand. The state is always icon and words.
 */
export function AlertCard({
  title,
  subject,
  detail,
  openedAt,
  status,
  takenBy,
  takenAt,
  resolvedAt,
  closedBy,
  onTake,
  pending = false,
  onClose,
  closing = false,
  className,
}: AlertCardProps) {
  const { t } = useI18n();
  const { icon: Icon, label, tone, border } = STATUS[status];
  const closedByHand = status === "resolved" && Boolean(closedBy);
  const canTake = status === "open" && Boolean(onTake);
  const canClose = status !== "resolved" && Boolean(onClose);
  return (
    <article
      data-alert={status}
      className={cn(
        "grid grid-cols-1 gap-3 rounded-card border bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center",
        border,
        className,
      )}
    >
      <div className="grid min-w-0 gap-1">
        <p className={cn("flex items-center gap-2 text-xs font-semibold", tone)}>
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {t(closedByHand ? "alert.status.closed" : label)}
        </p>
        <h3 className="text-base font-semibold break-words">{title}</h3>
        {subject ? <p className="text-sm break-words">{subject}</p> : null}
        {detail ? <p className="text-sm break-words text-text-muted tabular-nums">{detail}</p> : null}
        <p className="text-xs text-text-muted tabular-nums">
          {t("alert.openedAt", { time: openedAt })}
          {takenAt ? ` · ${t("alert.takenBy", { name: takenBy || t("log.user.unnamed"), time: takenAt })}` : null}
          {resolvedAt
            ? ` · ${
                closedByHand
                  ? t("alert.closedBy", { name: closedBy ?? "", time: resolvedAt })
                  : t("alert.resolvedAt", { time: resolvedAt })
              }`
            : null}
        </p>
      </div>
      {canTake || canClose ? (
        <div className="flex flex-wrap gap-2">
          {canTake ? (
            <button
              type="button"
              onClick={onTake}
              disabled={pending}
              aria-busy={pending}
              className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-button bg-info px-4 text-base font-semibold text-on-info disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? (
                <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
              ) : (
                <Hand aria-hidden="true" className="size-5" />
              )}
              {t("alert.take")}
            </button>
          ) : null}
          {canClose ? (
            <button
              type="button"
              onClick={onClose}
              disabled={closing}
              aria-busy={closing}
              className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-button border border-line-strong bg-surface px-4 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {closing ? (
                <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
              ) : (
                <X aria-hidden="true" className="size-5" />
              )}
              {t("alert.close")}
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
