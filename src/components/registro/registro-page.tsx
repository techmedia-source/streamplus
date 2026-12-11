import { getRouteApi } from "@tanstack/react-router";
import { Download, FilterX, Lock, RefreshCw, ScrollText } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, FormError, SelectField, TextField } from "@/components/account/fields";
import { CommandLogList, type LogEntry } from "@/components/streamplus";
import { COMMAND } from "@/contracts/agent-contract";
import { useI18n } from "@/i18n";
import {
  csvDelimiter,
  formatDuration,
  isDay,
  isLogPhase,
  LOG_EXPORT_MAX_ROWS,
  LOG_PHASES,
  LOG_SEARCH_MAX,
  logFileName,
  logSearch,
  toCsv,
  type LogFilters,
  type LogRow,
} from "@/lib/command-log";
import {
  fetchLogForExport,
  useCommandLog,
  useLogInputs,
  useLogUsers,
} from "@/lib/command-log-data";
import {
  commandErrorKey,
  commandLabelKey,
  commandValue,
  lateResultKey,
  ORG_EVENT,
} from "@/lib/command-text";
import { COMMAND_UNVERIFIED, type CommandPhase } from "@/lib/commands";
import { deliverFile } from "@/lib/downloads";
import { errorKey } from "@/lib/errors";
import { inputName } from "@/lib/inputs";
import { commandLogScope, type CommandLogScope } from "@/lib/roles";
import { DESKTOP_QUERY, useMediaQuery } from "@/lib/use-media-query";

import { AdminLog } from "./admin-log-view";
import { ADMIN_VIEW, LogBackLink, LogKindSwitch } from "./log-chrome";

const route = getRouteApi("/_authenticated/altro_/registro");

/** A file ready sooner than this is saved by the same tap that asked for it. */
const DIRECT_DOWNLOAD_MS = 800;

/** Types offered by the filter: the commands and the organization events the database writes. */
const LOG_TYPES: string[] = [...Object.values(COMMAND), ...Object.values(ORG_EVENT)];

const phaseLabel = {
  queued: "cmd.phase.queued",
  running: "cmd.phase.running",
  done: "cmd.phase.done",
  failed: "cmd.phase.failed",
  expired: "cmd.phase.expired",
  rejected: "cmd.phase.rejected",
  unverified: "cmd.phase.unverified",
} as const satisfies Record<CommandPhase, string>;

export function RegistroPage() {
  const { t } = useI18n();
  const { current } = useAccess();
  const { vista } = route.useSearch();
  if (!current) return <FormError>{t("err.generic")}</FormError>;
  const scope = commandLogScope(current.role);
  // A viewer reads no command: the database returns none to them anyway.
  if (scope === "none") {
    return (
      <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
        <LogBackLink />
        <h1 className="text-xl font-semibold">{t("log.title")}</h1>
        <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-4 py-12 text-center">
          <Lock aria-hidden="true" className="size-8 text-offline" />
          <p className="text-sm text-text-muted">{t("log.restricted")}</p>
        </div>
      </div>
    );
  }
  return vista === ADMIN_VIEW ? (
    <AdminLog key={current.orgId} orgId={current.orgId} scope={scope} />
  ) : (
    <Log orgId={current.orgId} scope={scope} />
  );
}

function Log({ orgId, scope }: { orgId: string; scope: Exclude<CommandLogScope, "none"> }) {
  const { t, locale, localeTag } = useI18n();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const desktop = useMediaQuery(DESKTOP_QUERY);

  const filters = useMemo<LogFilters>(
    () => ({
      ...(isDay(search.da) ? { from: search.da } : {}),
      ...(isDay(search.a) ? { to: search.a } : {}),
      ...(scope === "all" && search.utente ? { user: search.utente } : {}),
      ...(search.ingresso ? { input: search.ingresso } : {}),
      ...(search.tipo ? { type: search.tipo } : {}),
      ...(isLogPhase(search.esito) ? { phase: search.esito } : {}),
      ...(logSearch(search.cerca) ? { search: logSearch(search.cerca) } : {}),
    }),
    [search.da, search.a, search.utente, search.ingresso, search.tipo, search.esito, search.cerca, scope],
  );
  const filtered = Object.keys(filters).length > 0;

  const log = useCommandLog(orgId, filters);
  const users = useLogUsers(orgId, scope === "all");
  const inputs = useLogInputs(orgId);
  const rows = useMemo(() => log.data?.pages.flat() ?? [], [log.data]);

  const [exporting, setExporting] = useState(false);
  const [ready, setReady] = useState<{ blob: Blob; name: string; count: number } | null>(null);

  const setFilter = (
    key: "da" | "a" | "utente" | "ingresso" | "tipo" | "esito" | "cerca",
    value: string,
  ) => {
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
  // The name is searched a moment after typing stops, so the list does not reload at every key.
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
    void navigate({ to: ".", replace: true, search: {} });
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

  const userText = (row: Pick<LogRow, "requested_by" | "user_name" | "user_email">) =>
    row.user_name ??
    row.user_email ??
    t(row.requested_by ? "log.user.unnamed" : "log.user.system");
  // Names come from the snapshot taken when the command was sent, never from today's rows.
  const inputText = (row: LogRow) => row.input_label ?? t("log.input.none");
  const commandText = (type: string) => {
    const key = commandLabelKey(type);
    return key ? t(key) : type;
  };
  const paramsText = (row: LogRow): string | null => {
    if (row.type.startsWith("route.")) {
      const kind = row.type.slice("route.".length).toUpperCase();
      const target = row.output_label
        ? `→ ${row.output_label} (${kind})`
        : `→ ${t("regia.log.unknownOutput")}`;
      return row.replaced_input_label
        ? `${target} · ${t("log.replaced", { name: row.replaced_input_label })}`
        : target;
    }
    const value = commandValue(row.params);
    if (value !== null && row.type === COMMAND.liveSetLatency) {
      return t("unit.ms", { value: number(value) });
    }
    if (value !== null && row.type === COMMAND.liveSetBitrate) {
      return t("unit.kbps", { value: number(value) });
    }
    if (row.type === ORG_EVENT.deletionRequested) {
      const after = (row.params as { delete_after?: unknown } | null)?.delete_after;
      return typeof after === "string" ? t("log.deleteAfter", { date: dateTime(after) }) : null;
    }
    const raw = JSON.stringify(row.params ?? {});
    return raw === "{}" || raw === "null" ? null : raw;
  };
  const errorText = (error: string | null) => {
    const key = commandErrorKey(error);
    return key ? t(key) : null;
  };
  const lateText = (row: LogRow): string | null => {
    const key = lateResultKey(row.late_status);
    if (!key) return null;
    const outcome = t(key);
    const lateError = errorText(row.late_error);
    return lateError ? `${outcome} · ${lateError}` : outcome;
  };
  // The database files "not confirmed" under failed (its filter too): told apart here.
  const phaseOf = (row: LogRow): CommandPhase => {
    if (row.phase === "failed" && row.error === COMMAND_UNVERIFIED) return "unverified";
    return isLogPhase(row.phase) ? row.phase : "queued";
  };

  const entries: LogEntry[] = rows.map((row) => ({
    id: row.id,
    time: dateTime(row.created_at),
    user: userText(row),
    input: inputText(row),
    command: commandText(row.type),
    params: paramsText(row),
    phase: phaseOf(row),
    error: errorText(row.error),
    late: lateText(row),
    duration: formatDuration(row.duration_ms, localeTag),
  }));

  const exportCsv = async () => {
    setExporting(true);
    setReady(null);
    const started = Date.now();
    try {
      const { rows: all, truncated } = await fetchLogForExport(orgId, filters);
      const header = [
        t("log.col.time"),
        t("log.col.user"),
        t("log.csv.email"),
        t("log.csv.hub"),
        t("log.col.input"),
        t("log.col.type"),
        t("log.csv.code"),
        t("log.col.params"),
        t("log.csv.replaced"),
        t("log.col.outcome"),
        t("log.csv.error"),
        t("log.csv.late"),
        t("log.csv.lateAt"),
        t("log.csv.durationMs"),
        t("log.csv.id"),
      ];
      const cells = all.map((row) => [
        row.created_at,
        userText(row),
        row.user_email,
        row.streamhub_label,
        inputText(row),
        commandText(row.type),
        row.type,
        paramsText(row),
        row.replaced_input_label,
        t(phaseLabel[phaseOf(row)]),
        errorText(row.error),
        lateText(row),
        row.late_at,
        row.duration_ms,
        row.id,
      ]);
      const blob = new Blob([toCsv(header, cells, csvDelimiter(locale))], {
        type: "text/csv;charset=utf-8",
      });
      const file = { blob, name: logFileName(new Date()), count: all.length };
      if (truncated) toast.warning(t("log.export.truncated", { max: number(LOG_EXPORT_MAX_ROWS) }));
      // A browser saves a file only right after a tap: when preparing it took longer, the file
      // waits for a second tap on "Download".
      if (Date.now() - started < DIRECT_DOWNLOAD_MS) await deliverFile(file.blob, file.name);
      else setReady(file);
    } catch (error) {
      toast.error(t(errorKey(error)));
    } finally {
      setExporting(false);
    }
  };

  const userOptions = users.data ?? [];
  const inputOptions = inputs.data ?? [];

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4">
      <LogBackLink />
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t("log.title")}</h1>
        <p className="text-sm text-text-muted">
          {t(scope === "own" ? "log.intro.own" : "log.intro.all")} {t("log.intro.readonly")}
        </p>
      </div>
      <LogKindSwitch kind="comandi" />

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
          label={t("log.filter.name")}
          hint={t("log.filter.name.hint")}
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
                {userText({
                  requested_by: user.user_id,
                  user_name: user.user_name,
                  user_email: user.user_email,
                })}
              </option>
            ))}
            {filters.user && !userOptions.some((user) => user.user_id === filters.user) ? (
              <option value={filters.user}>{t("log.user.unnamed")}</option>
            ) : null}
          </SelectField>
        ) : null}
        <SelectField
          label={t("log.col.input")}
          value={filters.input ?? ""}
          onChange={(event) => setFilter("ingresso", event.target.value)}
        >
          <option value="">{t("log.filter.anyInput")}</option>
          {inputOptions.map((input) => (
            <option key={input.id} value={input.id}>
              {inputName(input)}
            </option>
          ))}
          {filters.input && !inputOptions.some((input) => input.id === filters.input) ? (
            <option value={filters.input}>{t("log.input.none")}</option>
          ) : null}
        </SelectField>
        <SelectField
          label={t("log.col.type")}
          value={filters.type ?? ""}
          onChange={(event) => setFilter("tipo", event.target.value)}
        >
          <option value="">{t("log.filter.anyType")}</option>
          {LOG_TYPES.map((type) => (
            <option key={type} value={type}>
              {commandText(type)}
            </option>
          ))}
          {filters.type && !LOG_TYPES.includes(filters.type) ? (
            <option value={filters.type}>{filters.type}</option>
          ) : null}
        </SelectField>
        <SelectField
          label={t("log.col.outcome")}
          value={filters.phase ?? ""}
          onChange={(event) => setFilter("esito", event.target.value)}
        >
          <option value="">{t("log.filter.anyOutcome")}</option>
          {LOG_PHASES.map((phase) => (
            <option key={phase} value={phase}>
              {t(phaseLabel[phase])}
            </option>
          ))}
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
            {t(filtered ? "log.empty.filtered" : "log.empty")}
          </p>
        </div>
      ) : (
        <>
          <CommandLogList entries={entries} layout={desktop ? "table" : "cards"} />
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-text-muted tabular-nums" aria-live="polite">
              {t(log.hasNextPage ? "log.count.more" : "log.count", { count: number(entries.length) })}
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
