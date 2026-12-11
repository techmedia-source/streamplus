import { getRouteApi } from "@tanstack/react-router";
import { Download, FilterX, RefreshCw, ScrollText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ActionButton, FormError, SelectField, TextField } from "@/components/account/fields";
import { AdminLogList, type AdminLogEntry } from "@/components/streamplus";
import { useI18n, type MessageKey } from "@/i18n";
import {
  ADMIN_ACTIONS,
  adminActionKey,
  adminChanges,
  adminFieldKey,
  adminSubjectIsAlertEvent,
  type AdminChange,
  type AdminLogFilters,
  type AdminLogRow,
} from "@/lib/admin-log";
import { alertTitleKey, isAlertEvent, SYSTEM_CLOSE_REASONS, type SystemCloseReason } from "@/lib/alerts";
import { fetchAdminLogForExport, useAdminLog, useAdminLogUsers } from "@/lib/admin-log-data";
import {
  csvDelimiter,
  isDay,
  LOG_EXPORT_MAX_ROWS,
  LOG_SEARCH_MAX,
  logFileName,
  logSearch,
  toCsv,
} from "@/lib/command-log";
import { deliverFile } from "@/lib/downloads";
import { errorKey } from "@/lib/errors";
import { ORG_ROLES, type CommandLogScope, type OrgRole } from "@/lib/roles";
import { DESKTOP_QUERY, useMediaQuery } from "@/lib/use-media-query";

import { LogBackLink, LogKindSwitch } from "./log-chrome";

const route = getRouteApi("/_authenticated/altro_/registro");
const DIRECT_DOWNLOAD_MS = 800;
const DATE_FIELDS: readonly string[] = ["expires_at", "delete_after", "registered_at"];

/** The administration log: every change to the settings, read only, with filters and export. */
export function AdminLog({ orgId, scope }: { orgId: string; scope: Exclude<CommandLogScope, "none"> }) {
  const { t, locale, localeTag } = useI18n();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const desktop = useMediaQuery(DESKTOP_QUERY);

  const filters = useMemo<AdminLogFilters>(
    () => ({
      ...(isDay(search.da) ? { from: search.da } : {}),
      ...(isDay(search.a) ? { to: search.a } : {}),
      ...(scope === "all" && search.utente ? { user: search.utente } : {}),
      ...(search.tipo ? { action: search.tipo } : {}),
      ...(logSearch(search.cerca) ? { search: logSearch(search.cerca) } : {}),
    }),
    [search.da, search.a, search.utente, search.tipo, search.cerca, scope],
  );
  const filtered = Object.keys(filters).length > 0;

  const log = useAdminLog(orgId, filters);
  const users = useAdminLogUsers(orgId, scope === "all");
  const rows = useMemo(() => log.data?.pages.flat() ?? [], [log.data]);

  const [exporting, setExporting] = useState(false);
  const [ready, setReady] = useState<{ blob: Blob; name: string; count: number } | null>(null);

  const setFilter = (key: "da" | "a" | "utente" | "tipo" | "cerca", value: string) => {
    setReady(null);
    void navigate({
      to: ".",
      replace: true,
      search: (prev) => {
        const { [key]: _removed, ...rest } = prev;
        return value ? { ...rest, [key]: value } : rest;
      },
    });
  };
  const [nameText, setNameText] = useState(search.cerca ?? "");
  useEffect(() => {
    const wanted = logSearch(nameText) ?? "";
    if (wanted === (search.cerca ?? "")) return;
    const timer = window.setTimeout(() => setFilter("cerca", wanted), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setFilter changes identity at every render
  }, [nameText, search.cerca]);

  const reset = () => {
    setNameText("");
    setReady(null);
    void navigate({ to: ".", replace: true, search: { vista: "amministrazione" } });
  };

  const number = (value: number) => new Intl.NumberFormat(localeTag).format(value);
  const dateTime = (iso: string) =>
    new Intl.DateTimeFormat(localeTag, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(iso));

  const userText = (row: Pick<AdminLogRow, "actor_id" | "user_name" | "user_email" | "action">) =>
    row.user_name ??
    row.user_email ??
    t(
      row.actor_id
        ? "log.user.unnamed"
        : row.action === "agent.registered"
          ? "adminlog.user.agent"
          : "log.user.system",
    );
  const actionText = (action: string) => {
    const key = adminActionKey(action);
    return key ? t(key) : action;
  };
  const valueText = (change: AdminChange, value: string | null | undefined): string => {
    if (value === null || value === undefined) return t("adminlog.value.empty");
    if (change.field === "role" && (ORG_ROLES as readonly string[]).includes(value)) {
      return t(`role.${value as OrgRole}` as MessageKey);
    }
    if (change.field === "notify_roles") {
      return value
        .split(",")
        .map((role) =>
          (ORG_ROLES as readonly string[]).includes(role) ? t(`role.${role as OrgRole}` as MessageKey) : role,
        )
        .join(", ");
    }
    if (change.field === "enabled") return t(value === "true" ? "rule.on" : "rule.off");
    if (change.field === "threshold") return `${value}%`;
    if (change.field === "duration_s") return `${value} s`;
    if (change.field === "alert") return isAlertEvent(value) ? t(alertTitleKey(value)) : value;
    if (change.field === "reason" && (SYSTEM_CLOSE_REASONS as readonly string[]).includes(value)) {
      return t(`alert.reason.${value as SystemCloseReason}` as MessageKey);
    }
    if (DATE_FIELDS.includes(change.field) && !Number.isNaN(Date.parse(value))) {
      return dateTime(value);
    }
    return value;
  };
  const subjectText = (row: Pick<AdminLogRow, "action" | "subject_label">) =>
    row.subject_label && adminSubjectIsAlertEvent(row.action)
      ? t(alertTitleKey(row.subject_label))
      : row.subject_label;
  const changeText = (change: AdminChange): string => {
    const label = t(adminFieldKey(change.field));
    if ("before" in change && "after" in change) {
      return `${label}: ${valueText(change, change.before)} → ${valueText(change, change.after)}`;
    }
    return `${label}: ${valueText(change, "after" in change ? change.after : change.before)}`;
  };
  const sideText = (row: AdminLogRow, side: "before" | "after"): string | null => {
    const parts = adminChanges(row.before, row.after)
      .filter((change) => side in change)
      .map((change) => `${t(adminFieldKey(change.field))}: ${valueText(change, change[side])}`);
    return parts.length > 0 ? parts.join(" · ") : null;
  };

  const entries: AdminLogEntry[] = rows.map((row) => ({
    id: row.id,
    time: dateTime(row.created_at),
    user: userText(row),
    action: actionText(row.action),
    subject: subjectText(row),
    changes: adminChanges(row.before, row.after).map(changeText),
  }));

  const exportCsv = async () => {
    setExporting(true);
    setReady(null);
    const started = Date.now();
    try {
      const { rows: all, truncated } = await fetchAdminLogForExport(orgId, filters);
      const header = [
        t("log.col.time"),
        t("log.col.user"),
        t("log.csv.email"),
        t("adminlog.col.action"),
        t("adminlog.csv.code"),
        t("adminlog.col.subject"),
        t("adminlog.csv.before"),
        t("adminlog.csv.after"),
        t("log.csv.id"),
      ];
      const cells = all.map((row) => [
        row.created_at,
        userText(row),
        row.user_email,
        actionText(row.action),
        row.action,
        subjectText(row),
        sideText(row, "before"),
        sideText(row, "after"),
        row.id,
      ]);
      const blob = new Blob([toCsv(header, cells, csvDelimiter(locale))], {
        type: "text/csv;charset=utf-8",
      });
      const file = { blob, name: logFileName(new Date(), "amministrazione"), count: all.length };
      if (truncated) toast.warning(t("log.export.truncated", { max: number(LOG_EXPORT_MAX_ROWS) }));
      if (Date.now() - started < DIRECT_DOWNLOAD_MS) await deliverFile(file.blob, file.name);
      else setReady(file);
    } catch (error) {
      toast.error(t(errorKey(error)));
    } finally {
      setExporting(false);
    }
  };

  const userOptions = users.data ?? [];
  const actions: readonly string[] = ADMIN_ACTIONS;

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4">
      <LogBackLink />
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t("log.title")}</h1>
        <p className="text-sm text-text-muted">
          {t(scope === "own" ? "adminlog.intro.own" : "adminlog.intro.all")}{" "}
          {t("adminlog.intro.readonly")}
        </p>
      </div>
      <LogKindSwitch kind="amministrazione" />

      <form
        aria-label={t("log.filters")}
        onSubmit={(event) => event.preventDefault()}
        className="grid grid-cols-1 gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <TextField
          label={t("log.filter.from")}
          type="date"
          value={filters.from ?? ""}
          max={filters.to}
          onChange={(event) => setFilter("da", event.target.value)}
        />
        <TextField
          label={t("log.filter.to")}
          type="date"
          value={filters.to ?? ""}
          min={filters.from}
          onChange={(event) => setFilter("a", event.target.value)}
        />
        <TextField
          label={t("adminlog.filter.name")}
          hint={t("adminlog.filter.name.hint")}
          type="search"
          value={nameText}
          maxLength={LOG_SEARCH_MAX}
          onChange={(event) => setNameText(event.target.value)}
        />
        {scope === "all" ? (
          <SelectField
            label={t("log.col.user")}
            value={filters.user ?? ""}
            onChange={(event) => setFilter("utente", event.target.value)}
          >
            <option value="">{t("log.filter.anyUser")}</option>
            {userOptions.map((user) => (
              <option key={user.user_id} value={user.user_id}>
                {user.user_name ?? user.user_email ?? t("log.user.unnamed")}
              </option>
            ))}
            {filters.user && !userOptions.some((user) => user.user_id === filters.user) ? (
              <option value={filters.user}>{t("log.user.unnamed")}</option>
            ) : null}
          </SelectField>
        ) : null}
        <SelectField
          label={t("adminlog.col.action")}
          value={filters.action ?? ""}
          onChange={(event) => setFilter("tipo", event.target.value)}
        >
          <option value="">{t("adminlog.filter.anyAction")}</option>
          {actions.map((action) => (
            <option key={action} value={action}>
              {actionText(action)}
            </option>
          ))}
          {filters.action && !actions.includes(filters.action) ? (
            <option value={filters.action}>{filters.action}</option>
          ) : null}
        </SelectField>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <ActionButton tone="secondary" onClick={() => void exportCsv()} pending={exporting}>
          {exporting ? null : <Download aria-hidden="true" className="size-5" />}
          {t("log.export")}
        </ActionButton>
        {ready ? (
          <ActionButton
            onClick={() => {
              void deliverFile(ready.blob, ready.name);
              setReady(null);
            }}
          >
            <Download aria-hidden="true" className="size-5" />
            {t("log.export.download", { count: number(ready.count) })}
          </ActionButton>
        ) : null}
        <ActionButton
          tone="secondary"
          onClick={() => void log.refetch()}
          pending={log.isRefetching && !log.isFetchingNextPage}
        >
          {log.isRefetching && !log.isFetchingNextPage ? null : (
            <RefreshCw aria-hidden="true" className="size-5" />
          )}
          {t("log.refresh")}
        </ActionButton>
        {filtered ? (
          <ActionButton tone="secondary" onClick={reset}>
            <FilterX aria-hidden="true" className="size-5" />
            {t("live.filter.reset")}
          </ActionButton>
        ) : null}
      </div>

      {log.isPending ? (
        <p className="text-sm text-text-muted">{t("common.loading")}</p>
      ) : log.isError ? (
        <FormError>{t(errorKey(log.error))}</FormError>
      ) : entries.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-12 text-center">
          <ScrollText aria-hidden="true" className="size-8 text-offline" />
          <p className="text-sm text-text-muted">
            {t(filtered ? "adminlog.empty.filtered" : "adminlog.empty")}
          </p>
        </div>
      ) : (
        <>
          <AdminLogList entries={entries} layout={desktop ? "table" : "cards"} />
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-text-muted tabular-nums" aria-live="polite">
              {t(log.hasNextPage ? "adminlog.count.more" : "adminlog.count", {
                count: number(entries.length),
              })}
            </p>
            {log.hasNextPage ? (
              <ActionButton
                tone="secondary"
                onClick={() => void log.fetchNextPage()}
                pending={log.isFetchingNextPage}
              >
                {t("log.more")}
              </ActionButton>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
