import { Lock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, FormError, Panel } from "@/components/account/fields";
import { useI18n, type MessageKey } from "@/i18n";
import {
  ALERT_EVENTS,
  alertTitleKey,
  NOTIFIABLE_ROLES,
  RULE_DURATION_MAX_S,
  RULE_LOSS_MAX_PCT,
  RULE_LOSS_MIN_PCT,
  RULE_TIMEZONE,
  ruleCanBeDisabled,
  ruleDraft,
  ruleHasThreshold,
  ruleProblems,
  ruleValues,
  sameRuleValues,
  type RuleDraft,
  type RuleProblem,
} from "@/lib/alerts";
import { useAlertRules, useUpdateAlertRule, type AlertRule } from "@/lib/alerts-data";
import { errorKey } from "@/lib/errors";
import { canManageSettings } from "@/lib/roles";

import { SettingsFrame } from "./settings-frame";

const controlClass =
  "focus-ring min-h-12 w-full rounded-button border border-line-strong bg-bg px-3 text-base text-text tabular-nums";
const checkClass =
  "flex min-h-12 cursor-pointer items-center gap-3 rounded-button border border-line-strong bg-bg px-3 text-base font-semibold";
const labelClass = "text-sm font-semibold";
const legendClass = "text-xs font-semibold tracking-wide text-text-muted uppercase";

const problemText: Record<RuleProblem, MessageKey> = {
  locked: "err.ruleLocked",
  threshold: "rules.err.threshold",
  duration: "rules.err.duration",
  window: "rules.err.window",
  roles: "rules.err.roles",
};

/** Alert rules of the organization: owner and admin only; the database decides and logs. */
export function AlertRulesPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const allowed = canManageSettings(current?.role);
  return (
    <SettingsFrame
      back="settings"
      title={t("settings.alerts")}
      intro={t("rules.intro")}
      allowed={allowed && !!current}
    >
      {current && allowed ? <Rules key={current.orgId} orgId={current.orgId} /> : null}
    </SettingsFrame>
  );
}

function Rules({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const rules = useAlertRules(orgId);
  if (rules.isPending) return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  if (rules.isError) return <FormError>{t(errorKey(rules.error))}</FormError>;
  const order = (rule: AlertRule) => {
    const index = (ALERT_EVENTS as readonly string[]).indexOf(rule.event);
    return index === -1 ? ALERT_EVENTS.length : index;
  };
  return (
    <>
      {[...rules.data]
        .sort((a, b) => order(a) - order(b))
        .map((rule) => (
          <RuleForm key={rule.id} orgId={orgId} rule={rule} />
        ))}
    </>
  );
}

function RuleForm({ orgId, rule }: { orgId: string; rule: AlertRule }) {
  const { t } = useI18n();
  const update = useUpdateAlertRule(orgId);
  const [draft, setDraft] = useState<RuleDraft>(() => ruleDraft(rule));
  const set = (patch: Partial<RuleDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const title = t(alertTitleKey(rule.event));
  const lockedOn = !ruleCanBeDisabled(rule.event);
  const problems = ruleProblems(rule.event, draft);
  const unchanged =
    problems.length === 0 &&
    sameRuleValues(ruleValues(rule.event, draft), ruleValues(rule.event, ruleDraft(rule)));
  const id = (name: string) => `rule-${rule.id}-${name}`;

  return (
    <Panel title={title} description={t(`rules.about.${rule.event}` as MessageKey)}>
      <form
        data-rule-form={rule.event}
        className="grid grid-cols-1 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (problems.length > 0) return;
          update.mutate(
            { id: rule.id, values: ruleValues(rule.event, draft) },
            {
              onSuccess: () => toast.success(t("rules.saved", { rule: title })),
              onError: (error) => toast.error(t(errorKey(error))),
            },
          );
        }}
      >
        {lockedOn ? (
          <p className="flex items-start gap-2 text-sm" data-rule-locked>
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-text-muted" />
            <span>{t("rules.alwaysOn")}</span>
          </p>
        ) : (
          <label className={checkClass}>
            <input
              type="checkbox"
              name="enabled"
              className="size-5 shrink-0 accent-info"
              checked={draft.enabled}
              onChange={(event) => set({ enabled: event.target.checked })}
            />
            <span>{t(draft.enabled ? "rules.enabled.on" : "rules.enabled.off")}</span>
          </label>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {ruleHasThreshold(rule.event) ? (
            <div className="grid gap-1.5">
              <label htmlFor={id("threshold")} className={labelClass}>
                {t("rules.threshold")}
              </label>
              <input
                id={id("threshold")}
                name="threshold"
                type="number"
                inputMode="decimal"
                min={RULE_LOSS_MIN_PCT}
                max={RULE_LOSS_MAX_PCT}
                step="0.1"
                value={draft.threshold}
                onChange={(event) => set({ threshold: event.target.value })}
                className={controlClass}
              />
              <p className="text-xs text-text-muted">
                {t("rules.threshold.hint", { min: RULE_LOSS_MIN_PCT, max: RULE_LOSS_MAX_PCT })}
              </p>
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <label htmlFor={id("duration")} className={labelClass}>
              {t("rules.duration")}
            </label>
            <input
              id={id("duration")}
              name="duration"
              type="number"
              inputMode="numeric"
              min={0}
              max={RULE_DURATION_MAX_S}
              step="1"
              value={draft.durationS}
              onChange={(event) => set({ durationS: event.target.value })}
              className={controlClass}
            />
            <p className="text-xs text-text-muted">
              {t("rules.duration.hint", { max: RULE_DURATION_MAX_S })}
            </p>
          </div>
        </div>

        <fieldset className="grid gap-2">
          <legend className={legendClass}>{t("rules.window")}</legend>
          <label className={checkClass}>
            <input
              type="checkbox"
              name="window"
              className="size-5 shrink-0 accent-info"
              checked={draft.windowOn}
              onChange={(event) => set({ windowOn: event.target.checked })}
            />
            <span>{t(draft.windowOn ? "rules.window.on" : "rules.window.off")}</span>
          </label>
          {draft.windowOn ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-1.5">
                <label htmlFor={id("from")} className={labelClass}>
                  {t("rules.window.from")}
                </label>
                <input
                  id={id("from")}
                  name="from"
                  type="time"
                  value={draft.from}
                  onChange={(event) => set({ from: event.target.value })}
                  className={controlClass}
                />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor={id("to")} className={labelClass}>
                  {t("rules.window.to")}
                </label>
                <input
                  id={id("to")}
                  name="to"
                  type="time"
                  value={draft.to}
                  onChange={(event) => set({ to: event.target.value })}
                  className={controlClass}
                />
              </div>
            </div>
          ) : null}
          <p className="text-xs text-text-muted">{t("rules.window.zone", { zone: RULE_TIMEZONE })}</p>
        </fieldset>

        <fieldset className="grid gap-2">
          <legend className={legendClass}>{t("rules.roles")}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {NOTIFIABLE_ROLES.map((role) => (
              <label key={role} className={checkClass}>
                <input
                  type="checkbox"
                  name={`role-${role}`}
                  className="size-5 shrink-0 accent-info"
                  checked={draft.roles.includes(role)}
                  onChange={(event) =>
                    set({
                      roles: event.target.checked
                        ? [...draft.roles, role]
                        : draft.roles.filter((item) => item !== role),
                    })
                  }
                />
                <span className="min-w-0 truncate">{t(`role.${role}` as MessageKey)}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-text-muted">{t("rules.roles.hint")}</p>
        </fieldset>

        {problems.length > 0 ? (
          <FormError>{problems.map((problem) => t(problemText[problem])).join(" ")}</FormError>
        ) : null}
        <div>
          <ActionButton
            type="submit"
            pending={update.isPending}
            disabled={unchanged || problems.length > 0}
          >
            {t("rules.save")}
          </ActionButton>
        </div>
      </form>
    </Panel>
  );
}
