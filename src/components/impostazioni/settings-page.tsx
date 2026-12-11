import { Link } from "@tanstack/react-router";
import { ArrowRight, BellRing, Server, Tag, UserRoundCheck, UsersRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useAccess } from "@/components/account/access-context";
import { useI18n } from "@/i18n";
import { canAssignInputs, canManageSettings } from "@/lib/roles";

import { SettingsFrame } from "./settings-frame";

const rowClass =
  "focus-ring flex min-h-16 items-center gap-3 rounded-button border border-line-strong bg-surface px-4 py-2";

function RowBody({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <>
      <Icon aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{title}</span>
        <span className="block text-sm text-text-muted">{body}</span>
      </span>
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </>
  );
}

/** Entry of the settings: owner and admin see everything, regia only the input assignment. */
export function SettingsPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const manage = canManageSettings(current?.role);
  const assign = canAssignInputs(current?.role);
  return (
    <SettingsFrame back="more" title={t("settings.title")} allowed={manage || assign}>
      <nav aria-label={t("settings.title")} className="grid grid-cols-1 gap-2">
        {manage ? (
          <>
            <Link to="/altro/impostazioni/streamhub" className={rowClass}>
              <RowBody icon={Server} title={t("settings.hubs")} body={t("settings.hubs.body")} />
            </Link>
            <Link to="/altro/impostazioni/nomi" className={rowClass}>
              <RowBody icon={Tag} title={t("settings.names")} body={t("settings.names.body")} />
            </Link>
            <Link to="/altro/impostazioni/allarmi" className={rowClass}>
              <RowBody icon={BellRing} title={t("settings.alerts")} body={t("settings.alerts.body")} />
            </Link>
            <Link to="/altro/organizzazione" className={rowClass}>
              <RowBody
                icon={UsersRound}
                title={t("settings.users")}
                body={t("settings.users.body")}
              />
            </Link>
          </>
        ) : null}
        {assign ? (
          <Link to="/altro/impostazioni/assegnazioni" className={rowClass}>
            <RowBody
              icon={UserRoundCheck}
              title={t("settings.assign")}
              body={t("settings.assign.body")}
            />
          </Link>
        ) : null}
      </nav>
    </SettingsFrame>
  );
}
