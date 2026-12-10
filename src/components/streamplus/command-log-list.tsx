import { useI18n } from "@/i18n";
import type { CommandStatus } from "@/lib/commands";
import { cn } from "@/lib/utils";

import { CommandPhaseBadge } from "./command-status";

/** One command of the log, already in words. */
export interface LogEntry {
  id: string;
  /** Date and time the command was sent. */
  time: string;
  user: string;
  input: string;
  command: string;
  /** Parameters in words, e.g. "→ SDI 1"; null when the command has none. */
  params: string | null;
  phase: CommandStatus;
  /** Error reported by the Agent when the command failed. */
  error: string | null;
  duration: string | null;
  /** A result that arrived after the command was closed, in words. */
  late?: string | null | undefined;
}

export interface CommandLogListProps {
  entries: LogEntry[];
  /** A table from 1024 px, cards below. */
  layout: "table" | "cards";
  className?: string | undefined;
}

const DASH = "—";
const th = "border-b border-line px-3 py-2 text-xs font-semibold text-text-muted";
const td = "border-b border-line px-3 py-2 align-top text-sm";

/** The command log: who sent what, when, on which input, and how it ended. Read only. */
export function CommandLogList({ entries, layout, className }: CommandLogListProps) {
  const { t } = useI18n();

  if (layout === "cards") {
    return (
      <ul data-log="cards" className={cn("grid gap-2", className)}>
        {entries.map((entry) => (
          <li
            key={entry.id}
            data-phase={entry.phase}
            className="grid gap-1 rounded-card border border-line bg-surface p-3"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <span className="min-w-0 text-sm font-semibold break-words">
                {entry.command}
                {entry.params ? <span className="font-normal"> {entry.params}</span> : null}
              </span>
              <CommandPhaseBadge phase={entry.phase} />
            </div>
            <span className="text-sm break-words">{entry.input}</span>
            <span className="text-xs break-words text-text-muted">
              <span className="tabular-nums">{entry.time}</span>
              {" · "}
              {entry.user}
              {entry.duration ? (
                <>
                  {" · "}
                  <span className="tabular-nums">{entry.duration}</span>
                </>
              ) : null}
            </span>
            {entry.error ? (
              <span className="text-xs break-words text-text-muted">{entry.error}</span>
            ) : null}
            {entry.late ? (
              <span data-late className="text-xs break-words text-text-muted">{entry.late}</span>
            ) : null}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div
      data-log="table"
      className={cn("overflow-x-auto rounded-card border border-line bg-surface", className)}
    >
      <table className="w-full border-separate border-spacing-0 text-left">
        <caption className="sr-only">{t("log.title")}</caption>
        <thead>
          <tr>
            <th scope="col" className={th}>{t("log.col.time")}</th>
            <th scope="col" className={th}>{t("log.col.user")}</th>
            <th scope="col" className={th}>{t("log.col.input")}</th>
            <th scope="col" className={th}>{t("log.col.type")}</th>
            <th scope="col" className={th}>{t("log.col.params")}</th>
            <th scope="col" className={th}>{t("log.col.outcome")}</th>
            <th scope="col" className={cn(th, "text-right")}>{t("log.col.duration")}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} data-phase={entry.phase}>
              <td className={cn(td, "whitespace-nowrap tabular-nums")}>{entry.time}</td>
              <td className={cn(td, "break-words")}>{entry.user}</td>
              <td className={cn(td, "break-words")}>{entry.input}</td>
              <td className={cn(td, "font-semibold")}>{entry.command}</td>
              <td className={cn(td, "break-words")}>{entry.params ?? DASH}</td>
              <td className={td}>
                <CommandPhaseBadge phase={entry.phase} />
                {entry.error ? (
                  <span className="block text-xs break-words text-text-muted">{entry.error}</span>
                ) : null}
                {entry.late ? (
                  <span data-late className="block text-xs break-words text-text-muted">{entry.late}</span>
                ) : null}
              </td>
              <td className={cn(td, "text-right whitespace-nowrap tabular-nums")}>
                {entry.duration ?? DASH}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
