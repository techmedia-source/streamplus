import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

/** One change to the organization's settings, already in words. */
export interface AdminLogEntry {
  id: string;
  time: string;
  user: string;
  action: string;
  /** StreamHub, input, output or person the change is about. */
  subject: string | null;
  /** One line per field, e.g. "Nome: Regia 1 → Regia A". */
  changes: string[];
}

export interface AdminLogListProps {
  entries: AdminLogEntry[];
  /** A table from 1024 px, cards below. */
  layout: "table" | "cards";
  className?: string | undefined;
}

const DASH = "—";
const th = "border-b border-line px-3 py-2 text-xs font-semibold text-text-muted";
const td = "border-b border-line px-3 py-2 align-top text-sm";

/** The administration log: who changed what, when, with the value before and after. Read only. */
export function AdminLogList({ entries, layout, className }: AdminLogListProps) {
  const { t } = useI18n();

  if (layout === "cards") {
    return (
      <ul data-log="admin-cards" className={cn("grid gap-2", className)}>
        {entries.map((entry) => (
          <li key={entry.id} className="grid gap-1 rounded-card border border-line bg-surface p-3">
            <span className="text-sm font-semibold break-words">{entry.action}</span>
            {entry.subject ? <span className="text-sm break-words">{entry.subject}</span> : null}
            {entry.changes.map((change) => (
              <span key={change} className="text-sm break-words text-text-muted">
                {change}
              </span>
            ))}
            <span className="text-xs break-words text-text-muted">
              <span className="tabular-nums">{entry.time}</span>
              {" · "}
              {entry.user}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div
      data-log="admin-table"
      className={cn("overflow-x-auto rounded-card border border-line bg-surface", className)}
    >
      <table className="w-full border-separate border-spacing-0 text-left">
        <caption className="sr-only">{t("log.kind.admin")}</caption>
        <thead>
          <tr>
            <th scope="col" className={th}>{t("log.col.time")}</th>
            <th scope="col" className={th}>{t("log.col.user")}</th>
            <th scope="col" className={th}>{t("adminlog.col.action")}</th>
            <th scope="col" className={th}>{t("adminlog.col.subject")}</th>
            <th scope="col" className={th}>{t("adminlog.col.change")}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className={cn(td, "whitespace-nowrap tabular-nums")}>{entry.time}</td>
              <td className={cn(td, "break-words")}>{entry.user}</td>
              <td className={cn(td, "font-semibold")}>{entry.action}</td>
              <td className={cn(td, "break-words")}>{entry.subject ?? DASH}</td>
              <td className={cn(td, "break-words")}>
                {entry.changes.length === 0
                  ? DASH
                  : entry.changes.map((change) => (
                      <span key={change} className="block">
                        {change}
                      </span>
                    ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
