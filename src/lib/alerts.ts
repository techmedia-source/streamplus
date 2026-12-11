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
  hubUnreachable: "hub.unreachable",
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
  "hub.unreachable": { threshold: null, durationS: 30 },
};

/** Roles a rule notifies unless it says otherwise; an operator only for the inputs assigned to them. */
export const DEFAULT_ALERT_ROLES: readonly OrgRole[] = ["owner", "admin", "regia", "operatore"];
/** "StreamHub non raggiungibile" starts without the operators. */
export const HUB_UNREACHABLE_ROLES: readonly OrgRole[] = ["owner", "admin", "regia"];

/** Roles a rule may notify: never the viewer. Mirror of `alert_rules_notify_roles_check`. */
export const NOTIFIABLE_ROLES: readonly OrgRole[] = ["owner", "admin", "regia", "operatore"];
/** Limits the database enforces on a rule (`alert_rules_*_check`). */
export const RULE_DURATION_MAX_S = 600;
export const RULE_LOSS_MIN_PCT = 1;
export const RULE_LOSS_MAX_PCT = 50;
/** The time window of every rule is read in this zone; it cannot be changed. */
export const RULE_TIMEZONE = "Europe/Rome";

/**
 * The alerts that say the system is blind: only duration and roles change, they are never
 * switched off. Mirror of the trigger `alert_rules_before_update` (`rule_cannot_be_disabled`).
 */
export const ALWAYS_ON_EVENTS: readonly AlertEvent[] = ["agent.offline", "hub.unreachable"];
export function ruleCanBeDisabled(event: string): boolean {
  return !(ALWAYS_ON_EVENTS as readonly string[]).includes(event);
}
/** Only the high loss has a threshold, in percent. */
export function ruleHasThreshold(event: string): boolean {
  return event === ALERT_EVENT.lossHigh;
}

/** What the settings form holds for one rule, as typed. */
export interface RuleDraft {
  enabled: boolean;
  threshold: string;
  durationS: string;
  /** Empty: the rule is active all day. Otherwise both ends, as HH:MM. */
  windowOn: boolean;
  from: string;
  to: string;
  roles: readonly string[];
}
export interface RuleValues {
  enabled: boolean;
  threshold: number | null;
  duration_s: number;
  active_from: string | null;
  active_to: string | null;
  notify_roles: string[];
}
export type RuleProblem = "locked" | "threshold" | "duration" | "window" | "roles";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const hhmm = (value: string | null | undefined) => (value ? value.slice(0, 5) : "");

export function ruleDraft(rule: {
  enabled: boolean;
  threshold: number | null;
  duration_s: number;
  active_from: string | null;
  active_to: string | null;
  notify_roles: readonly string[];
}): RuleDraft {
  return {
    enabled: rule.enabled,
    threshold: rule.threshold === null ? "" : String(rule.threshold),
    durationS: String(rule.duration_s),
    windowOn: rule.active_from !== null && rule.active_to !== null,
    from: hhmm(rule.active_from),
    to: hhmm(rule.active_to),
    roles: NOTIFIABLE_ROLES.filter((role) => rule.notify_roles.includes(role)),
  };
}

/** What stops a draft from being saved. The database checks the same limits and decides. */
export function ruleProblems(event: string, draft: RuleDraft): RuleProblem[] {
  const problems: RuleProblem[] = [];
  if (!draft.enabled && !ruleCanBeDisabled(event)) problems.push("locked");
  if (ruleHasThreshold(event)) {
    const value = Number(draft.threshold.replace(",", "."));
    if (draft.threshold.trim() === "" || !(value >= RULE_LOSS_MIN_PCT && value <= RULE_LOSS_MAX_PCT)) {
      problems.push("threshold");
    }
  }
  const duration = Number(draft.durationS);
  if (!/^\d+$/.test(draft.durationS.trim()) || duration > RULE_DURATION_MAX_S) problems.push("duration");
  if (draft.windowOn && (!HHMM.test(draft.from) || !HHMM.test(draft.to) || draft.from === draft.to)) {
    problems.push("window");
  }
  if (!draft.roles.some((role) => (NOTIFIABLE_ROLES as readonly string[]).includes(role))) {
    problems.push("roles");
  }
  return problems;
}

/** The values a valid draft writes. */
export function ruleValues(event: string, draft: RuleDraft): RuleValues {
  return {
    enabled: draft.enabled,
    threshold: ruleHasThreshold(event) ? Number(draft.threshold.replace(",", ".")) : null,
    duration_s: Number(draft.durationS),
    active_from: draft.windowOn ? draft.from : null,
    active_to: draft.windowOn ? draft.to : null,
    notify_roles: NOTIFIABLE_ROLES.filter((role) => draft.roles.includes(role)),
  };
}

export function sameRuleValues(a: RuleValues, b: RuleValues): boolean {
  return (
    a.enabled === b.enabled &&
    a.threshold === b.threshold &&
    a.duration_s === b.duration_s &&
    a.active_from === b.active_from &&
    a.active_to === b.active_to &&
    a.notify_roles.join() === b.notify_roles.join()
  );
}

/**
 * Why the database closed an alert whose condition did not end: its StreamHub was removed or
 * its Agent revoked (`agents_close_hub_alert`). Shown as a closure with its reason, never as
 * "rientrato".
 */
export const SYSTEM_CLOSE_REASONS = ["streamhub_removed", "agent_revoked"] as const;
export type SystemCloseReason = (typeof SYSTEM_CLOSE_REASONS)[number];
export function systemCloseReason(
  alert: Pick<AlertRow, "resolved_at" | "resolved_by_name" | "close_note">,
): SystemCloseReason | null {
  if (!alert.resolved_at || alert.resolved_by_name) return null;
  return (SYSTEM_CLOSE_REASONS as readonly string[]).includes(alert.close_note ?? "")
    ? (alert.close_note as SystemCloseReason)
    : null;
}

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

/**
 * Whether each event is a condition that lasts (true) or a moment (false), as read from the
 * database table `alert_event_kinds`: the only place that says it. The app keeps no list.
 */
export type AlertEventKinds = ReadonlyMap<string, boolean>;

export const ALERT_EVENT_UNCLASSIFIED = "alert_event_unclassified";

/** Strict reading, for checks: an event missing from the classification is an error. */
export function alertEventLasting(kinds: AlertEventKinds, event: string): boolean {
  const lasting = kinds.get(event);
  if (lasting === undefined) throw new Error(ALERT_EVENT_UNCLASSIFIED);
  return lasting;
}

/**
 * What closing by hand does: a momentary event is closed at once, a condition that lasts is
 * silenced until it ends. Like `close_alert`, an event missing from the classification is
 * treated as lasting. `undefined` until the classification has been read: no control is shown.
 */
export type AlertCloseKind = "close" | "silence";

export function alertCloseKind(
  kinds: AlertEventKinds | undefined,
  event: string,
): AlertCloseKind | undefined {
  if (!kinds) return undefined;
  return kinds.get(event) === false ? "close" : "silence";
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
  "hub.unreachable": "alert.event.hubUnreachable",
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
