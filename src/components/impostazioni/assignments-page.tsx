import { useAccess } from "@/components/account/access-context";
import { FormError } from "@/components/account/fields";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { inputName, inputSlot } from "@/lib/inputs";
import { canAssignInputs } from "@/lib/roles";
import { useSettingsHubs, useSettingsNames } from "@/lib/settings-data";

import { InputAssignees } from "./input-assignees";
import { SettingsFrame } from "./settings-frame";

export function AssignmentsPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const allowed = canAssignInputs(current?.role);
  return (
    <SettingsFrame
      back="settings"
      title={t("settings.assign")}
      intro={t("assign.intro")}
      allowed={allowed && !!current}
    >
      {current ? <Assignments key={current.orgId} orgId={current.orgId} /> : null}
    </SettingsFrame>
  );
}

function Assignments({ orgId }: { orgId: string }) {
  const { t } = useI18n();
  const hubs = useSettingsHubs(orgId);
  const names = useSettingsNames(orgId);
  if (hubs.isPending || names.isPending) {
    return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  }
  if (hubs.isError) return <FormError>{t(errorKey(hubs.error))}</FormError>;
  if (names.isError) return <FormError>{t(errorKey(names.error))}</FormError>;
  if (names.data.inputs.length === 0) {
    return (
      <p className="rounded-card border border-line bg-surface p-4 text-sm text-text-muted">
        {t("assign.empty")}
      </p>
    );
  }
  const hubName = new Map(hubs.data.hubs.map((hub) => [hub.id, hub.name]));
  return (
    <ul className="grid grid-cols-1 gap-3">
      {names.data.inputs.map((input) => (
        <li
          key={input.id}
          data-input={input.id}
          className="grid grid-cols-1 gap-3 rounded-card border border-line bg-surface p-4"
        >
          <div className="min-w-0">
            <h2 className="text-base font-semibold break-words">{inputName(input)}</h2>
            <p className="text-sm text-text-muted tabular-nums">
              {inputSlot(input.hub_index)} · {hubName.get(input.streamhub_id) ?? ""}
            </p>
          </div>
          <InputAssignees orgId={orgId} inputId={input.id} inputLabel={inputName(input)} />
        </li>
      ))}
    </ul>
  );
}
