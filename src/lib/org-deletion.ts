import type { OrgRole } from "./roles";

/** An organization stays suspended this many days before it is deleted (set by the database). */
export const ORG_DELETION_DAYS = 30;

/** The authenticator code must have been entered at most this long before asking for deletion. */
export const FRESH_CODE_MINUTES = 10;

/**
 * What a member gets of a suspended organization: owners the notice, the log export and the
 * way back; everyone else only "contact the owner". Mirror of the database rule in
 * `has_org_access`.
 */
export type SuspensionView = "active" | "owner" | "member";

export function suspensionView(
  role: OrgRole | undefined,
  deleteAfter: string | null | undefined,
): SuspensionView {
  if (!deleteAfter) return "active";
  return role === "owner" ? "owner" : "member";
}

/** Whole days left before deletion, never below zero; the last partial day counts as one. */
export function daysUntilDeletion(deleteAfter: string, now: number): number {
  const left = new Date(deleteAfter).getTime() - now;
  if (!Number.isFinite(left) || left <= 0) return 0;
  return Math.ceil(left / 86_400_000);
}

/** The name typed to confirm must match the organization's, ignoring case and outer spaces. */
export function confirmsOrgName(typed: string, orgName: string): boolean {
  return typed.trim().toLowerCase() === orgName.trim().toLowerCase() && orgName.trim() !== "";
}

/** While suspended, an owner still opens the log to export it; every other section waits. */
export function isOpenWhileSuspended(pathname: string): boolean {
  return pathname === "/altro/registro" || pathname.startsWith("/altro/registro/");
}
