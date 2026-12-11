import { COMMAND_UNVERIFIED, type CommandPhase, type CommandStatus } from "./commands";

/** Rows of the command log read per page on screen. */
export const LOG_PAGE_SIZE = 50;
/** Rows read per request while exporting (the most the database returns at once). */
export const LOG_EXPORT_PAGE_SIZE = 1000;
/** An export stops at this many rows: a longer log is exported by narrowing the period. */
export const LOG_EXPORT_MAX_ROWS = 20_000;

/** Outcomes offered by the log's filter, in the order a command goes through them. */
export const LOG_PHASES: readonly CommandStatus[] = [
  "queued",
  "running",
  "done",
  "failed",
  "expired",
  "rejected",
];

export function isLogPhase(value: unknown): value is CommandStatus {
  return typeof value === "string" && (LOG_PHASES as readonly string[]).includes(value);
}

/** One command as the log shows it. */
export interface LogRow {
  id: string;
  created_at: string;
  type: string;
  params: unknown;
  /** Outcome: a command still queued after its expiry reads "expired". */
  phase: string;
  error: string | null;
  /** From the request to the end of the command; null while it has not ended. */
  duration_ms: number | null;
  requested_by: string | null;
  user_name: string | null;
  /** Only owner and admin receive it. */
  user_email: string | null;
  input_id: string | null;
  /** Names as they were when the command was sent: the log never shows today's names. */
  input_label: string | null;
  /** Output of a route command. */
  output_label: string | null;
  /** Input that was on that output when the route command was sent. */
  replaced_input_label: string | null;
  streamhub_label: string | null;
  /** Result the Agent wrote after the command was closed for lack of one: done, failed or rejected. */
  late_status: string | null;
  late_error: string | null;
  late_at: string | null;
}

/** Display phase from the log RPC; done filtering still uses the stored status. */
export function logCommandPhase(row: Pick<LogRow, "phase" | "error"> & { late_status?: string | null }): CommandPhase {
  if (row.phase === "failed" && row.late_status === "done") return "done_late";
  if (row.phase === "failed" && row.error === COMMAND_UNVERIFIED) return "unverified";
  if (row.phase === "sent_unverifiable") return "sent_unverifiable";
  return isLogPhase(row.phase) ? row.phase : "queued";
}

export interface LogFilters {
  /** First day shown, as YYYY-MM-DD in the device's time zone. */
  from?: string | undefined;
  /** Last day shown, included. */
  to?: string | undefined;
  user?: string | undefined;
  input?: string | undefined;
  type?: string | undefined;
  phase?: string | undefined;
  /** Part of an input or output name as it was when the command was sent. */
  search?: string | undefined;
}

/** Longest text searched in the names of the log. */
export const LOG_SEARCH_MAX = 80;

export function logSearch(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().slice(0, LOG_SEARCH_MAX);
  return text || undefined;
}

function dayStart(value: string | undefined, addDays = 0): Date | null {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day + addDays);
  // 2026-02-31 is not a day.
  const real = new Date(year, month - 1, day);
  return real.getMonth() === month - 1 && real.getDate() === day ? date : null;
}

export function isDay(value: unknown): value is string {
  return typeof value === "string" && dayStart(value) !== null;
}

/**
 * The period of the log as instants: from the start of the first day to the end of the last one
 * (the last day is included), in the device's time zone.
 */
export function logRange(
  from: string | undefined,
  to: string | undefined,
): { from: string | null; to: string | null } {
  return {
    from: dayStart(from)?.toISOString() ?? null,
    to: dayStart(to, 1)?.toISOString() ?? null,
  };
}

/** Duration of a command: milliseconds under one second, seconds with one decimal above. */
export function formatDuration(ms: number | null, localeTag: string): string | null {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = new Intl.NumberFormat(localeTag, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(ms / 1000);
  return `${seconds} s`;
}

export type CsvCell = string | number | null;

/** Spreadsheets in Italian read `;` as the column separator, in English `,`. */
export function csvDelimiter(locale: string): ";" | "," {
  return locale === "it" ? ";" : ",";
}

/**
 * A text starting with = + - or @ (or a tab or return before them) would run as a formula in a
 * spreadsheet: an apostrophe in front makes it plain text.
 */
export function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: CsvCell, delimiter: string): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = neutralizeFormula(value);
  return text.includes('"') || text.includes(delimiter) || /[\r\n]/.test(text)
    ? `"${text.replaceAll('"', '""')}"`
    : text;
}

/** CSV text with a header row, CRLF line ends and the byte order mark spreadsheets expect. */
export function toCsv(header: readonly string[], rows: readonly CsvCell[][], delimiter: string): string {
  const lines = [header, ...rows].map((row) =>
    row.map((cell) => csvCell(cell, delimiter)).join(delimiter),
  );
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function logFileName(now: Date, kind: "comandi" | "amministrazione" = "comandi"): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return kind === "comandi"
    ? `streamplus-registro-${stamp}.csv`
    : `streamplus-registro-${kind}-${stamp}.csv`;
}
