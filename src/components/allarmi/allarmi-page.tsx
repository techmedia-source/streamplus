import { Link } from "@tanstack/react-router";
import { BellOff, BellRing } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { FormError } from "@/components/account/fields";
import { AlertCard, AlertNoteSheet } from "@/components/streamplus";
import { useI18n, type MessageKey } from "@/i18n";
import {
  alertCloseKind,
  alertNumbers,
  alertStatus,
  alertTitleKey,
  canCloseAlert,
  splitAlerts,
  systemCloseReason,
  type AlertRow,
} from "@/lib/alerts";
import { useAcknowledgeAlert, useAlertEventKinds, useAlerts, useCloseAlert } from "@/lib/alerts-data";
import type { OrgRole } from "@/lib/roles";
import { commandLabelKey } from "@/lib/command-text";
import { errorKey } from "@/lib/errors";

export function AllarmiPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  if (!current) return <FormError>{t("err.generic")}</FormError>;
  return <Alarms key={current.orgId} orgId={current.orgId} role={current.role} />;
}

function Alarms({ orgId, role }: { orgId: string; role: OrgRole | undefined }) {
  const { t, localeTag } = useI18n();
  const alerts = useAlerts(orgId);
  const take = useAcknowledgeAlert(orgId);
  const close = useCloseAlert(orgId);
  const mayClose = canCloseAlert(role);
  const { open, silenced, history } = splitAlerts(alerts.data ?? []);
  const [closingId, setClosingId] = useState<string | null>(null);
  const closingAlert = (alerts.data ?? []).find((row) => row.id === closingId) ?? null;
  const kinds = useAlertEventKinds().data;
  const closingKind = closingAlert ? alertCloseKind(kinds, closingAlert.event) : undefined;

  const number = (value: number, digits = 0) =>
    new Intl.NumberFormat(localeTag, { maximumFractionDigits: digits }).format(value);
  const time = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(localeTag, {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(new Date(iso))
      : null;

  const detail = (alert: AlertRow): string | null => {
    const { value, durationS } = alertNumbers(alert.payload);
    if (alert.event === "loss.high" && value !== null) {
      return t("alert.detail.loss", { value: number(value, 1), seconds: number(durationS ?? 0) });
    }
    if (alert.event === "agent.offline" && durationS !== null) {
      return t("alert.detail.silent", { seconds: number(durationS) });
    }
    if (alert.event === "hub.unreachable" && durationS !== null) {
      return t("alert.detail.hubUnreachable", { seconds: number(durationS) });
    }
    if (alert.event === "command.no_response") {
      const type = (alert.payload as { command_type?: unknown } | null)?.command_type;
      if (typeof type !== "string") return null;
      const key = commandLabelKey(type);
      return key ? t(key) : type;
    }
    return null;
  };

  const card = (alert: AlertRow) => {
    const reason = systemCloseReason(alert);
    const closeKind = alertCloseKind(kinds, alert.event);
    return (
    <li key={alert.id}>
      <AlertCard
        title={t(alertTitleKey(alert.event))}
        subject={[alert.input_label, alert.streamhub_label].filter(Boolean).join(" · ") || null}
        detail={detail(alert)}
        openedAt={time(alert.opened_at) ?? ""}
        status={alertStatus(alert)}
        takenBy={alert.acknowledged_by_name}
        takenAt={time(alert.acknowledged_at)}
        resolvedAt={time(alert.resolved_at)}
        pending={take.isPending && take.variables === alert.id}
        closedBy={alert.resolved_by_name}
        closeReason={reason ? t(`alert.reason.${reason}` as MessageKey) : null}
        onTake={() =>
          take.mutate(alert.id, { onError: (error) => toast.error(t(errorKey(error))) })
        }
        silencedBy={alert.silenced_by_name}
        silencedAt={time(alert.silenced_at)}
        note={reason ? null : alert.close_note}
        closeKind={closeKind}
        onClose={mayClose && closeKind ? () => setClosingId(alert.id) : undefined}
      />
    </li>
    );
  };

  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h1 className="truncate text-xl font-semibold">{t("nav.alarms")}</h1>
        <Link
          to="/altro/notifiche"
          className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-button border border-line-strong bg-surface px-4 text-base font-semibold"
        >
          <BellRing aria-hidden="true" className="size-5" />
          {t("alert.notifications")}
        </Link>
      </div>

      {alerts.isPending ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : alerts.isError ? (
        <FormError>{t(errorKey(alerts.error))}</FormError>
      ) : (
        <>
          <section aria-labelledby="alerts-open" className="grid gap-3">
            <h2 id="alerts-open" className="text-base font-semibold tabular-nums">
              {t("alert.open.title", { count: number(open.length) })}
            </h2>
            {open.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-10 text-center">
                <BellOff aria-hidden="true" className="size-8 text-offline" />
                <p className="text-sm text-text-muted">{t("alert.open.empty")}</p>
              </div>
            ) : (
              <ul aria-live="polite" className="grid gap-2">
                {open.map(card)}
              </ul>
            )}
          </section>

          {silenced.length > 0 ? (
            <section aria-labelledby="alerts-silenced" className="grid gap-3">
              <div className="grid gap-1">
                <h2 id="alerts-silenced" className="text-base font-semibold tabular-nums">
                  {t("alert.silenced.title", { count: number(silenced.length) })}
                </h2>
                <p className="text-sm text-text-muted">{t("alert.silenced.body")}</p>
              </div>
              <ul className="grid gap-2">{silenced.map(card)}</ul>
            </section>
          ) : null}

          <section aria-labelledby="alerts-history" className="grid gap-3">
            <h2 id="alerts-history" className="text-base font-semibold">
              {t("alert.history.title")}
            </h2>
            {history.length === 0 ? (
              <p className="text-sm text-text-muted">{t("alert.history.empty")}</p>
            ) : (
              <ul className="grid gap-2">{history.map(card)}</ul>
            )}
          </section>
        </>
      )}

      {closingAlert && closingKind ? (
        <AlertNoteSheet
          key={closingAlert.id}
          open
          onOpenChange={(next) => {
            if (!next) setClosingId(null);
          }}
          kind={closingKind}
          subject={[t(alertTitleKey(closingAlert.event)), closingAlert.input_label, closingAlert.streamhub_label]
            .filter(Boolean)
            .join(" · ")}
          pending={close.isPending}
          onConfirm={(note) =>
            close.mutate(
              { alertId: closingAlert.id, note },
              {
                onSuccess: () => setClosingId(null),
                onError: (error) => toast.error(t(errorKey(error))),
              },
            )
          }
        />
      ) : null}
    </div>
  );
}
