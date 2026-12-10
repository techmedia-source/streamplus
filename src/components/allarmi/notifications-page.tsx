import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, BellOff, BellRing, CircleCheck, Send, Smartphone, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, FormError, Panel } from "@/components/account/fields";
import { useI18n, type MessageKey } from "@/i18n";
import { alertTitleKey, ALERT_EVENTS } from "@/lib/alerts";
import { useAlertRules, useToggleAlertRule, type AlertRule } from "@/lib/alerts-data";
import { errorKey } from "@/lib/errors";
import { IOS_PUSH_MIN_VERSION, pushAvailability, type PushAvailability } from "@/lib/push";
import { currentPushEndpoint, disablePush, enablePush, readPushEnvironment } from "@/lib/push-device";
import { getPushPublicKey, sendTestPush } from "@/lib/push.functions";
import { canManageMembers } from "@/lib/roles";

const deviceKey = ["push-device"] as const;

const blockedText: Record<Exclude<PushAvailability, "available">, MessageKey> = {
  framed: "push.state.framed",
  "needs-install": "push.state.needsInstall",
  unsupported: "push.state.unsupported",
  blocked: "push.state.blocked",
};

export function NotificationsPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
      <Link
        to="/altro"
        className="focus-ring inline-flex min-h-11 items-center gap-2 justify-self-start rounded-button text-sm font-semibold text-text-muted"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t("nav.more")}
      </Link>
      <h1 className="text-xl font-semibold">{t("push.title")}</h1>
      <DevicePanel />
      <Panel title={t("push.ios.title")} description={t("push.ios.body", { version: IOS_PUSH_MIN_VERSION })}>
        <ol className="grid list-decimal gap-2 pl-5 text-sm">
          <li>{t("push.ios.step1")}</li>
          <li>{t("push.ios.step2")}</li>
          <li>{t("push.ios.step3")}</li>
          <li>{t("push.ios.step4")}</li>
        </ol>
      </Panel>
      {current ? (
        <RulesPanel key={current.orgId} orgId={current.orgId} canEdit={canManageMembers(current.role)} />
      ) : null}
    </div>
  );
}

/** Notifications on this device: on, off, and a test. */
function DevicePanel() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const fetchKey = useServerFn(getPushPublicKey);
  const test = useServerFn(sendTestPush);

  const device = useQuery({
    queryKey: deviceKey,
    queryFn: async () => {
      const availability = pushAvailability(readPushEnvironment());
      const endpoint = availability === "available" ? await currentPushEndpoint() : null;
      return { availability, endpoint };
    },
    staleTime: 0,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: deviceKey });

  const enable = useMutation({
    mutationFn: async () => {
      const { publicKey } = await fetchKey();
      if (!publicKey) throw { code: "push_not_configured" };
      await enablePush(publicKey);
    },
    onSuccess: () => toast.success(t("push.enabled")),
    onError: (error) => toast.error(t(errorKey(error))),
    onSettled: refresh,
  });
  const disable = useMutation({
    mutationFn: disablePush,
    onSuccess: () => toast.success(t("push.disabled")),
    onError: (error) => toast.error(t(errorKey(error))),
    onSettled: refresh,
  });
  const sendTest = useMutation({
    mutationFn: async (endpoint: string) => {
      const { sent } = await test({ data: { endpoint } });
      if (!sent) throw { code: "push_test_failed" };
    },
    onSuccess: () => toast.success(t("push.test.sent")),
    onError: (error) => toast.error(t(errorKey(error))),
  });

  const state = device.data;
  return (
    <Panel title={t("push.device.title")} description={t("push.device.body")}>
      {!state ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : state.availability !== "available" ? (
        <p data-push-state={state.availability} className="flex items-start gap-2 text-sm font-medium">
          {state.availability === "needs-install" ? (
            <Smartphone aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-info" />
          ) : (
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
          )}
          <span>{t(blockedText[state.availability])}</span>
        </p>
      ) : state.endpoint ? (
        <>
          <p data-push-state="on" className="flex items-center gap-2 text-sm font-semibold text-ready">
            <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
            {t("push.state.on")}
          </p>
          <div className="flex flex-wrap gap-2">
            <ActionButton
              tone="secondary"
              pending={sendTest.isPending}
              onClick={() => state.endpoint && sendTest.mutate(state.endpoint)}
            >
              {sendTest.isPending ? null : <Send aria-hidden="true" className="size-5" />}
              {t("push.test")}
            </ActionButton>
            <ActionButton tone="secondary" pending={disable.isPending} onClick={() => disable.mutate()}>
              {disable.isPending ? null : <BellOff aria-hidden="true" className="size-5" />}
              {t("push.disable")}
            </ActionButton>
          </div>
        </>
      ) : (
        <>
          <p data-push-state="off" className="flex items-center gap-2 text-sm text-text-muted">
            <BellOff aria-hidden="true" className="size-4 shrink-0 text-offline" />
            {t("push.state.off")}
          </p>
          <ActionButton
            pending={enable.isPending}
            onClick={() => enable.mutate()}
            className="justify-self-start"
          >
            {enable.isPending ? null : <BellRing aria-hidden="true" className="size-5" />}
            {t("push.enable")}
          </ActionButton>
        </>
      )}
    </Panel>
  );
}

/** The alert rules of the organization: everyone reads them, owner and admin turn them on or off. */
function RulesPanel({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const { t, localeTag } = useI18n();
  const rules = useAlertRules(orgId);
  const toggle = useToggleAlertRule(orgId);
  const number = (value: number) => new Intl.NumberFormat(localeTag).format(value);

  const when = (rule: AlertRule) => {
    if (rule.threshold !== null && rule.duration_s > 0) {
      return t("rule.when.thresholdFor", {
        value: number(rule.threshold),
        seconds: number(rule.duration_s),
      });
    }
    if (rule.threshold !== null) return t("rule.when.threshold", { value: number(rule.threshold) });
    if (rule.duration_s > 0) return t("rule.when.after", { seconds: number(rule.duration_s) });
    return t("rule.when.now");
  };
  const order = (rule: AlertRule) => {
    const index = (ALERT_EVENTS as readonly string[]).indexOf(rule.event);
    return index === -1 ? ALERT_EVENTS.length : index;
  };
  const sorted = [...(rules.data ?? [])].sort((a, b) => order(a) - order(b));

  return (
    <Panel title={t("rule.title")} description={t(canEdit ? "rule.body.edit" : "rule.body.read")}>
      {rules.isPending ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : rules.isError ? (
        <FormError>{t(errorKey(rules.error))}</FormError>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {sorted.map((rule) => {
            const title = t(alertTitleKey(rule.event));
            return (
              <li
                key={rule.id}
                data-rule={rule.event}
                data-rule-enabled={rule.enabled}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-button border border-line-strong px-4 py-3"
              >
                <div className="grid min-w-0 gap-0.5">
                  <span className="text-base font-semibold break-words">{title}</span>
                  <span className="text-sm text-text-muted tabular-nums">{when(rule)}</span>
                  <span
                    className={
                      rule.enabled
                        ? "flex items-center gap-1.5 text-xs font-semibold text-ready"
                        : "flex items-center gap-1.5 text-xs font-semibold text-text-muted"
                    }
                  >
                    {rule.enabled ? (
                      <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
                    ) : (
                      <BellOff aria-hidden="true" className="size-4 shrink-0 text-offline" />
                    )}
                    {t(rule.enabled ? "rule.on" : "rule.off")}
                  </span>
                </div>
                {canEdit ? (
                  <ActionButton
                    tone="secondary"
                    aria-label={`${t(rule.enabled ? "rule.turnOff" : "rule.turnOn")}: ${title}`}
                    pending={toggle.isPending && toggle.variables?.id === rule.id}
                    onClick={() =>
                      toggle.mutate(
                        { id: rule.id, enabled: !rule.enabled },
                        { onError: (error) => toast.error(t(errorKey(error))) },
                      )
                    }
                  >
                    {t(rule.enabled ? "rule.turnOff" : "rule.turnOn")}
                  </ActionButton>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-text-muted">{t("rule.recipients")}</p>
    </Panel>
  );
}
