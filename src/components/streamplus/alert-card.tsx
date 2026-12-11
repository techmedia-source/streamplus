import { BellOff, CircleCheck, Hand, LoaderCircle, TriangleAlert, UserCheck, X } from "lucide-react";

import { useI18n } from "@/i18n";
import type { AlertCloseKind, AlertStatus } from "@/lib/alerts";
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
  /** Why the database closed it while its condition had not ended (e.g. "StreamHub rimosso"). */
  closeReason?: string | null | undefined;
  /** Missing when the alert is closed, already taken, or the person may not take it. */
  onTake?: (() => void) | undefined;
  pending?: boolean | undefined;
  /** Who silenced it, and when. */
  silencedBy?: string | null | undefined;
  silencedAt?: string | null | undefined;
  /** The note of who silenced or closed it by hand. */
  note?: string | null | undefined;
  /** Silencing or closing by hand; missing when the alert is closed, silenced or the role may not. */
  onClose?: (() => void) | undefined;
  /** `silence` for a condition that lasts, `close` for a momentary event. */
  closeKind?: AlertCloseKind | undefined;
  className?: string | undefined;
}

const STATUS = {
  open: { icon: TriangleAlert, label: "alert.status.open", tone: "text-error", border: "border-error" },
  taken: { icon: UserCheck, label: "alert.status.taken", tone: "text-info", border: "border-line-strong" },
  silenced: { icon: BellOff, label: "alert.status.silenced", tone: "text-text-muted", border: "border-line" },
  resolved: { icon: CircleCheck, label: "alert.status.resolved", tone: "text-ready", border: "border-line" },
} as const;

/**
 * One alert. "Ci penso io" leaves it open with the name of who took it. By hand, with a note, a
 * condition is silenced until it ends and a momentary event is closed. The state is always icon
 * and words.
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
  closeReason,
  onTake,
  pending = false,
  silencedBy,
  silencedAt,
  note,
  onClose,
  closeKind = "close",
  className,
}: AlertCardProps) {
  const { t } = useI18n();
  const { icon: Icon, label, tone, border } = STATUS[status];
  const closedByHand = status === "resolved" && Boolean(closedBy);
  const closedForReason = status === "resolved" && !closedByHand && Boolean(closeReason);
  const canTake = status === "open" && Boolean(onTake);
  const canClose = (status === "open" || status === "taken") && Boolean(onClose);
  const CloseIcon = closeKind === "silence" ? BellOff : X;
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
          {t(closedByHand ? "alert.status.closed" : closedForReason ? "alert.status.closedSystem" : label)}
        </p>
        <h3 className="text-base font-semibold break-words">{title}</h3>
        {subject ? <p className="text-sm break-words">{subject}</p> : null}
        {detail ? <p className="text-sm break-words text-text-muted tabular-nums">{detail}</p> : null}
        <p className="text-xs text-text-muted tabular-nums">
          {t("alert.openedAt", { time: openedAt })}
          {takenAt ? ` · ${t("alert.takenBy", { name: takenBy || t("log.user.unnamed"), time: takenAt })}` : null}
          {silencedAt
            ? ` · ${t("alert.silencedBy", { name: silencedBy || t("log.user.unnamed"), time: silencedAt })}`
            : null}
          {resolvedAt
            ? ` · ${
                closedByHand
                  ? t("alert.closedBy", { name: closedBy ?? "", time: resolvedAt })
                  : closedForReason
                    ? t("alert.closedFor", { reason: closeReason ?? "", time: resolvedAt })
                    : t("alert.resolvedAt", { time: resolvedAt })
              }`
            : null}
        </p>
        {note ? (
          <p className="text-sm break-words">
            <span className="text-text-muted">{t("alert.note.label")}: </span>
            {note}
          </p>
        ) : null}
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
              className="focus-ring inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-button border border-line-strong bg-surface px-4 text-base font-semibold"
            >
              <CloseIcon aria-hidden="true" className="size-5" />
              {t(closeKind === "silence" ? "alert.silence" : "alert.close")}
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
