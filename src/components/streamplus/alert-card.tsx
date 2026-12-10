import { CircleCheck, Hand, LoaderCircle, TriangleAlert, UserCheck } from "lucide-react";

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
  /** Missing when the alert is closed or the person may not take it. */
  onTake?: (() => void) | undefined;
  pending?: boolean | undefined;
  className?: string | undefined;
}

const STATUS = {
  open: { icon: TriangleAlert, label: "alert.status.open", tone: "text-error", border: "border-error" },
  taken: { icon: UserCheck, label: "alert.status.taken", tone: "text-info", border: "border-line" },
  resolved: { icon: CircleCheck, label: "alert.status.resolved", tone: "text-ready", border: "border-line" },
} as const;

/** One alert. Open alerts carry the "Ci penso io" button; the state is always icon and words. */
export function AlertCard({
  title,
  subject,
  detail,
  openedAt,
  status,
  takenBy,
  takenAt,
  resolvedAt,
  onTake,
  pending = false,
  className,
}: AlertCardProps) {
  const { t } = useI18n();
  const { icon: Icon, label, tone, border } = STATUS[status];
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
          {t(label)}
        </p>
        <h3 className="text-base font-semibold break-words">{title}</h3>
        {subject ? <p className="text-sm break-words">{subject}</p> : null}
        {detail ? <p className="text-sm break-words text-text-muted tabular-nums">{detail}</p> : null}
        <p className="text-xs text-text-muted tabular-nums">
          {t("alert.openedAt", { time: openedAt })}
          {takenAt ? ` · ${t("alert.takenBy", { name: takenBy || t("log.user.unnamed"), time: takenAt })}` : null}
          {resolvedAt ? ` · ${t("alert.resolvedAt", { time: resolvedAt })}` : null}
        </p>
      </div>
      {status === "open" && onTake ? (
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
    </article>
  );
}
