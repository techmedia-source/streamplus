import type { MessageKey } from "@/i18n";

const KNOWN: Record<string, MessageKey> = {
  // Database rules
  last_owner: "err.lastOwner",
  cannot_change_own_role: "err.ownRole",
  admin_cannot_touch_owner: "err.adminOwner",
  role_not_allowed: "err.roleNotAllowed",
  forbidden: "err.forbidden",
  invalid_email: "err.invalidEmail",
  invalid_name: "err.invalidName",
  already_member: "err.alreadyMember",
  invite_not_found: "invite.status.not_found",
  invite_revoked: "invite.status.revoked",
  invite_used: "invite.status.used",
  invite_expired: "invite.status.expired",
  invite_email_mismatch: "err.inviteEmail",
  email_not_confirmed: "err.emailNotConfirmed",
  command_output_locked: "err.outputLocked",
  command_wrong_output: "err.outputGone",
  command_not_available: "err.commandUnavailable",
  organization_suspended: "err.orgSuspended",
  fresh_code_required: "err.freshCode",
  org_name_mismatch: "err.orgName",
  org_already_suspended: "err.orgSuspended",
  org_not_suspended: "err.generic",
  alert_already_taken: "err.alertTaken",
  alert_already_closed: "err.alertClosed",
  alert_already_silenced: "err.alertSilenced",
  alert_note_required: "err.alertNote",
  invalid_subscription: "err.generic",
  invalid_location: "err.invalidLocation",
  agent_already_revoked: "err.agentRevoked",
  streamhub_read_only: "err.hubReadOnly",
  firmware_unknown: "err.firmwareUnknown",
  output_not_present: "err.outputAbsent",
  agent_dry_run: "err.agentDryRun",
  agent_offline: "err.agentOffline",
  rule_cannot_be_disabled: "err.ruleLocked",
  // A value outside the limits the database enforces (check constraint).
  "23514": "err.outOfRange",
  push_denied: "push.err.denied",
  push_not_configured: "push.err.notConfigured",
  // Sign-in service codes
  invalid_credentials: "err.invalidCredentials",
  weak_password: "err.weakPassword",
  same_password: "err.samePassword",
  over_email_send_rate_limit: "err.rateLimit",
  over_request_rate_limit: "err.rateLimit",
  mfa_verification_failed: "err.wrongCode",
  mfa_challenge_expired: "err.wrongCode",
  mfa_factor_name_conflict: "err.factorName",
  insufficient_aal: "err.codeRequired",
  otp_expired: "err.linkExpired",
};

/** Turns a failure from the database or the sign-in service into a translated message key. */
export function errorKey(error: unknown): MessageKey {
  if (error && typeof error === "object") {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (typeof code === "string" && KNOWN[code]) return KNOWN[code];
    if (typeof message === "string" && KNOWN[message]) return KNOWN[message];
  }
  return "err.generic";
}
