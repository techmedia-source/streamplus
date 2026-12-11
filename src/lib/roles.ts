/** Roles of a member inside an organization, from most to least privileged. */
export const ORG_ROLES = ["owner", "admin", "regia", "operatore", "viewer"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

/** A person may register at most this many authenticator apps. */
export const MAX_AUTHENTICATORS = 2;
/** An invitation link stays valid for this many days. */
export const INVITE_VALID_DAYS = 7;

/** Owner and admin must use an authenticator app. */
export function requiresAuthenticator(role: OrgRole): boolean {
  return role === "owner" || role === "admin";
}

export function canManageMembers(actor: OrgRole | undefined): boolean {
  return actor === "owner" || actor === "admin";
}

/** Owner and admin open the settings: StreamHubs, names, users and roles. */
export function canManageSettings(actor: OrgRole | undefined): boolean {
  return actor === "owner" || actor === "admin";
}

/** Owner and admin install the Agent of a StreamHub; everyone else asks them. */
export function canInstallAgent(actor: OrgRole | undefined): boolean {
  return actor === "owner" || actor === "admin";
}

/** Owner, admin and regia direct the broadcast: they route inputs to outputs and assign inputs. */
export function canDirect(actor: OrgRole | undefined): boolean {
  return actor === "owner" || actor === "admin" || actor === "regia";
}

/** Owner, admin and regia assign inputs to operators. Mirror of the policies on `input_assignments`. */
export function canAssignInputs(actor: OrgRole | undefined): boolean {
  return canDirect(actor);
}

/**
 * What a member reads of the command log: owner, admin and regia everything, an operator only the
 * commands they sent, a viewer nothing. Mirror of the database function `command_read_scope`.
 */
export type CommandLogScope = "all" | "own" | "none";
export function commandLogScope(actor: OrgRole | undefined): CommandLogScope {
  if (canDirect(actor)) return "all";
  return actor === "operatore" ? "own" : "none";
}

/** Roles the actor may give: an owner any role, an admin up to admin, everyone else none. */
export function assignableRoles(actor: OrgRole | undefined): OrgRole[] {
  if (actor === "owner") return [...ORG_ROLES];
  if (actor === "admin") return ORG_ROLES.filter((role) => role !== "owner");
  return [];
}

export interface MemberTarget {
  role: OrgRole;
  isSelf: boolean;
}

/** Nobody changes their own role; an admin never touches an owner. */
export function canChangeRole(actor: OrgRole | undefined, target: MemberTarget): boolean {
  if (!canManageMembers(actor) || target.isSelf) return false;
  return !(actor === "admin" && target.role === "owner");
}

export function canRemoveMember(actor: OrgRole | undefined, target: MemberTarget): boolean {
  return canChangeRole(actor, target);
}

/** Only an owner resets another member's authenticator apps. */
export function canResetAuthenticator(actor: OrgRole | undefined, target: MemberTarget): boolean {
  return actor === "owner" && !target.isSelf;
}

export type AccessGate = "verify-code" | "onboarding" | "enroll-authenticator" | "ready";

export interface GateInput {
  roles: OrgRole[];
  /** Level of the current session: aal2 once the authenticator code has been entered. */
  currentLevel: string | null;
  verifiedAuthenticators: number;
}

/**
 * What a signed-in person must do before reaching the app: enter the code when an app is
 * registered, create an organization when they belong to none, register an app when owner or admin.
 */
export function resolveGate({
  roles,
  currentLevel,
  verifiedAuthenticators,
}: GateInput): AccessGate {
  if (verifiedAuthenticators > 0 && currentLevel !== "aal2") return "verify-code";
  if (roles.length === 0) return "onboarding";
  if (roles.some(requiresAuthenticator) && verifiedAuthenticators === 0) {
    return "enroll-authenticator";
  }
  return "ready";
}

export type InvitationStatus = "pending" | "expired" | "used" | "revoked";

export function invitationStatus(
  invitation: { accepted_at: string | null; revoked_at: string | null; expires_at: string },
  now: number,
): InvitationStatus {
  if (invitation.revoked_at) return "revoked";
  if (invitation.accepted_at) return "used";
  return new Date(invitation.expires_at).getTime() <= now ? "expired" : "pending";
}
