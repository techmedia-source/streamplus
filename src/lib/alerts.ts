import type { MessageKey } from "@/i18n";

import type { OrgRole } from "./roles";

/** Events an alert rule can watch. The Agent, the database and the simulator send these names. */
export const ALERT_EVENT = {
  liveDropped: "live.dropped",
  unitDisconnected: "unit.disconnected",
  lossHigh: "loss.high",
  outputError: "output.error",
  agentOffline: "agent.offline",
  commandNoResponse: "command.no_response",
} as const;
export type AlertEvent = (typeof ALERT_EVENT)[keyof typeof ALERT_EVENT];
export const ALERT_EVENTS: readonly AlertEvent[] = Object.values(ALERT_EVENT);

/** Rules every new organization starts with (written by the database function `seed_alert_rules`). */
export const DEFAULT_ALERT_RULES: Record<AlertEvent, { threshold: number | null; durationS: number }> = {
  "live.dropped": { threshold: null, durationS: 0 },
  "unit.disconnected": { threshold: null, durationS: 0 },
  "loss.high": { threshold: 5, durationS: 10 },
  "output.error": { threshold: null, durationS: 0 },
  "agent.offline": { threshold: null, durationS: 60 },
  "command.no_response": { threshold: null, durationS: 0 },
};

/** Roles a rule notifies unless it says otherwise; an operator only for the inputs assigned to them. */
export const DEFAULT_ALERT_ROLES: readonly OrgRole[] = ["owner", "admin", "regia", "operatore"];

/** Closed alerts shown under the open ones. */
export const ALERT_HISTORY_LIMIT = 100;

export interface AlertRow {
  id: string;
  org_id: string;
  event: string;
  input_id: string | null;
  streamhub_id: string | null;
  /** Names as they were when the alert opened. */
  input_label: string | null;
  streamhub_label: string | null;
  payload: unknown;
  opened_at: string;
  acknowledged_by: string | null;
  acknowledged_by_name: string | null;
  acknowledged_at: string | null;
  resolved_at: string | null;
  /** Who closed it by hand; empty when the condition ended by itself. */
  resolved_by_name: string | null;
  /** Silenced by hand while the condition lasts: no notifications, no new alert for it. */
  silenced_at: string | null;
  silenced_by_name: string | null;
  /** The note written by whoever silenced or closed it. */
  close_note: string | null;
}

/**
 * "Ci penso io" does not close an alert: it stays open, with the name of who took it. A
 * condition that lasts can be silenced by hand, with a note: it stays so until the condition
 * ends, then closes by itself. Only a closed alert is history.
 */
export type AlertStatus = "open" | "taken" | "silenced" | "resolved";

export function alertStatus(
  alert: Pick<AlertRow, "acknowledged_at" | "resolved_at" | "silenced_at">,
): AlertStatus {
  if (alert.resolved_at) return "resolved";
  if (alert.silenced_at) return "silenced";
  return alert.acknowledged_at ? "taken" : "open";
}

/** Events that are a moment, not a condition: nothing ends them, they are closed by hand. */
export const MANUAL_CLOSE_EVENTS: readonly AlertEvent[] = ["live.dropped", "command.no_response"];

/**
 * What closing by hand does. Mirror of the database function `close_alert`: a momentary event
 * is closed at once, anything else is silenced until its condition ends.
 */
export type AlertCloseKind = "close" | "silence";

export function alertCloseKind(event: string): AlertCloseKind {
  return (MANUAL_CLOSE_EVENTS as readonly string[]).includes(event) ? "close" : "silence";
}

/** The note of who silences or closes by hand is required. */
export const ALERT_NOTE_MIN = 3;
export const ALERT_NOTE_MAX = 500;

export function isAlertNoteValid(note: string): boolean {
  const length = note.trim().length;
  return length >= ALERT_NOTE_MIN && length <= ALERT_NOTE_MAX;
}

/** Who silences or closes an alert by hand. Mirror of the database function `close_alert`. */
export function canCloseAlert(role: OrgRole | undefined): boolean {
  return role === "owner" || role === "admin" || role === "regia";
}

const newestFirst = (a: AlertRow, b: AlertRow) =>
  b.opened_at.localeCompare(a.opened_at) || b.id.localeCompare(a.id);

/**
 * Open alerts on top: those nobody took first, then the taken ones, each newest first.
 * Then the silenced ones, then the most recent closed ones.
 */
export function splitAlerts(rows: readonly AlertRow[]): {
  open: AlertRow[];
  silenced: AlertRow[];
  history: AlertRow[];
} {
  const sorted = [...rows].sort(newestFirst);
  return {
    open: [
      ...sorted.filter((row) => alertStatus(row) === "open"),
      ...sorted.filter((row) => alertStatus(row) === "taken"),
    ],
    silenced: sorted.filter((row) => alertStatus(row) === "silenced"),
    history: sorted.filter((row) => alertStatus(row) === "resolved").slice(0, ALERT_HISTORY_LIMIT),
  };
}

/** Alerts still waiting for someone: the number on the Alarms tab. */
export function untakenAlertCount(rows: readonly AlertRow[] | undefined): number {
  return rows ? rows.filter((row) => alertStatus(row) === "open").length : 0;
}

/** Number on the Alarms tab: nothing when no alert waits for someone, "99+" above 99. */
export function alertBadge(openCount: number): string | null {
  if (!(openCount > 0)) return null;
  return openCount > 99 ? "99+" : String(Math.floor(openCount));
}

const TITLES: Record<AlertEvent, MessageKey> = {
  "live.dropped": "alert.event.liveDropped",
  "unit.disconnected": "alert.event.unitDisconnected",
  "loss.high": "alert.event.lossHigh",
  "output.error": "alert.event.outputError",
  "agent.offline": "alert.event.agentOffline",
  "command.no_response": "alert.event.commandNoResponse",
};

export function isAlertEvent(value: unknown): value is AlertEvent {
  return typeof value === "string" && (ALERT_EVENTS as readonly string[]).includes(value);
}

export function alertTitleKey(event: string): MessageKey {
  return isAlertEvent(event) ? TITLES[event] : "alert.event.unknown";
}

/** `value` (e.g. the loss in percent) and `duration_s` of an alert, when the sender gave them. */
export function alertNumbers(payload: unknown): { value: number | null; durationS: number | null } {
  const record =
    payload !== null && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  const number = (key: string) => {
    const value = record[key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  return { value: number("value"), durationS: number("duration_s") };
}

/**
 * Who receives an alert. Mirror of the database function `can_see_alert`, used only to explain
 * the rules on screen: the roles of the rule, and an operator only for inputs assigned to them.
 */
export function alertReaches(
  role: OrgRole | undefined,
  notifyRoles: readonly string[],
  input: { id: string | null; assignedToMe: boolean },
): boolean {
  if (!role || !notifyRoles.includes(role)) return false;
  return role !== "operatore" || (input.id !== null && input.assignedToMe);
}
