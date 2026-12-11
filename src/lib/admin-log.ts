import type { MessageKey } from "@/i18n";

/** Everything the administration log records, in the order the filter lists it. */
export const ADMIN_ACTIONS = [
  "streamhub.added",
  "streamhub.updated",
  "streamhub.removed",
  "streamhub.firmware_approved",
  "agent.enrollment_created",
  "agent.registered",
  "agent.revoked",
  "input.renamed",
  "output.renamed",
  "member.invited",
  "invitation.revoked",
  "member.joined",
  "member.role_changed",
  "member.removed",
  "member.mfa_reset",
  "assignment.added",
  "assignment.removed",
  "org.deletion_requested",
  "org.deletion_cancelled",
  "alert_rule.updated",
  "alert.closed",
  "alert.unclassified",
] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

const actionKeys: Record<AdminAction, MessageKey> = {
  "streamhub.added": "adminlog.action.streamhubAdded",
  "streamhub.updated": "adminlog.action.streamhubUpdated",
  "streamhub.removed": "adminlog.action.streamhubRemoved",
  "streamhub.firmware_approved": "adminlog.action.firmwareApproved",
  "agent.enrollment_created": "adminlog.action.enrollmentCreated",
  "agent.registered": "adminlog.action.agentRegistered",
  "agent.revoked": "adminlog.action.agentRevoked",
  "input.renamed": "adminlog.action.inputRenamed",
  "output.renamed": "adminlog.action.outputRenamed",
  "member.invited": "adminlog.action.memberInvited",
  "invitation.revoked": "adminlog.action.invitationRevoked",
  "member.joined": "adminlog.action.memberJoined",
  "member.role_changed": "adminlog.action.roleChanged",
  "member.removed": "adminlog.action.memberRemoved",
  "member.mfa_reset": "adminlog.action.mfaReset",
  "assignment.added": "adminlog.action.assignmentAdded",
  "assignment.removed": "adminlog.action.assignmentRemoved",
  "org.deletion_requested": "adminlog.action.deletionRequested",
  "org.deletion_cancelled": "adminlog.action.deletionCancelled",
  "alert_rule.updated": "adminlog.action.alertRuleUpdated",
  "alert.closed": "adminlog.action.alertClosed",
  "alert.unclassified": "adminlog.action.alertUnclassified",
};

export function adminActionKey(action: string): MessageKey | null {
  return (actionKeys as Record<string, MessageKey | undefined>)[action] ?? null;
}

/** One row of the administration log, as the database returns it. */
export interface AdminLogRow {
  id: string;
  created_at: string;
  action: string;
  /** Empty when the Agent or the database did it. */
  actor_id: string | null;
  user_name: string | null;
  /** Only owner and admin receive it. */
  user_email: string | null;
  /** Name of the StreamHub, input, output or person, as it was at that moment. */
  subject_label: string | null;
  target_user_id: string | null;
  before: unknown;
  after: unknown;
}

/** Fields a row may carry in its before and after values. Never tokens, keys or codes. */
export const ADMIN_FIELDS = [
  "name",
  "location",
  "role",
  "user",
  "email",
  "version",
  "firmware",
  "expires_at",
  "delete_after",
  "registered_at",
  "enabled",
  "threshold",
  "duration_s",
  "active_from",
  "active_to",
  "notify_roles",
  "alert",
  "reason",
] as const;
export type AdminField = (typeof ADMIN_FIELDS)[number];

const fieldKeys: Record<AdminField, MessageKey> = {
  name: "adminlog.field.name",
  location: "adminlog.field.location",
  role: "adminlog.field.role",
  user: "adminlog.field.user",
  email: "adminlog.field.email",
  version: "adminlog.field.version",
  firmware: "adminlog.field.firmware",
  expires_at: "adminlog.field.expiresAt",
  delete_after: "adminlog.field.deleteAfter",
  registered_at: "adminlog.field.registeredAt",
  enabled: "adminlog.field.enabled",
  threshold: "adminlog.field.threshold",
  duration_s: "adminlog.field.durationS",
  active_from: "adminlog.field.activeFrom",
  active_to: "adminlog.field.activeTo",
  notify_roles: "adminlog.field.notifyRoles",
  alert: "adminlog.field.alert",
  reason: "adminlog.field.reason",
};
export const adminFieldKey = (field: AdminField): MessageKey => fieldKeys[field];

/** Fields that say who or what the row is about: shown once, never as "before → after". */
const IDENTITY_FIELDS: readonly AdminField[] = ["user", "email"];

export interface AdminChange {
  field: AdminField;
  /** `undefined`: the row has no "before" (or "after") side for this field. */
  before?: string | null;
  after?: string | null;
}

function side(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
const text = (value: unknown): string | null =>
  typeof value === "string"
    ? value
    : typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : Array.isArray(value) && value.every((item) => typeof item === "string")
        ? value.join(",")
        : null;

/** Rows whose subject is the code of an alert event, shown with the event's name. */
export function adminSubjectIsAlertEvent(action: string): boolean {
  return action === "alert_rule.updated";
}

/**
 * What a row changed, field by field. With both sides present a field reads "before → after"
 * (an empty side is a cleared value); with one side only, the row added or removed something.
 */
export function adminChanges(before: unknown, after: unknown): AdminChange[] {
  const was = side(before);
  const is = side(after);
  const changes: AdminChange[] = [];
  for (const field of ADMIN_FIELDS) {
    const a = was ? text(was[field]) : null;
    const b = is ? text(is[field]) : null;
    if (a === null && b === null) continue;
    if (was && is && !IDENTITY_FIELDS.includes(field)) {
      if (a !== b) changes.push({ field, before: a, after: b });
    } else if (b !== null) {
      changes.push({ field, after: b });
    } else {
      changes.push({ field, before: a });
    }
  }
  return changes;
}

export interface AdminLogFilters {
  from?: string | undefined;
  to?: string | undefined;
  user?: string | undefined;
  action?: string | undefined;
  search?: string | undefined;
}
