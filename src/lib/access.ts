import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Locale } from "@/i18n";

import { resolveGate, type AccessGate, type OrgRole } from "./roles";
import type { Theme } from "./theme";

export interface AccessMembership {
  orgId: string;
  orgName: string;
  role: OrgRole;
  /** Set while the organization is suspended: the moment it will be deleted. */
  deleteAfter: string | null;
}

export interface AccessProfile {
  displayName: string;
  locale: Locale;
  theme: Theme;
  lastOrganizationId: string | null;
}

export interface Authenticator {
  id: string;
  name: string;
  createdAt: string;
}

export interface AccessState {
  userId: string;
  profile: AccessProfile | null;
  memberships: AccessMembership[];
  /** Organization in use: the last one chosen, else the first. */
  current: AccessMembership | null;
  authenticators: Authenticator[];
  gate: AccessGate;
}

export const accessKey = (userId: string) => ["access", userId] as const;

async function loadAccess(userId: string): Promise<AccessState> {
  const [profileRes, membershipsRes, levelRes, factorsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, locale, theme, last_organization_id")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select("org_id, role, organizations(name, delete_after)")
      .eq("user_id", userId)
      .order("created_at"),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (profileRes.error) throw profileRes.error;
  if (membershipsRes.error) throw membershipsRes.error;
  if (levelRes.error) throw levelRes.error;
  if (factorsRes.error) throw factorsRes.error;

  const memberships: AccessMembership[] = membershipsRes.data.map((row) => ({
    orgId: row.org_id,
    orgName: row.organizations.name,
    role: row.role,
    deleteAfter: row.organizations.delete_after,
  }));
  const row = profileRes.data;
  const profile: AccessProfile | null = row
    ? {
        displayName: row.display_name,
        locale: row.locale === "en" ? "en" : "it",
        theme: row.theme === "light" ? "light" : "dark",
        lastOrganizationId: row.last_organization_id,
      }
    : null;
  const authenticators: Authenticator[] = factorsRes.data.totp.map((factor) => ({
    id: factor.id,
    name: factor.friendly_name ?? "",
    createdAt: factor.created_at,
  }));

  return {
    userId,
    profile,
    memberships,
    current:
      memberships.find((m) => m.orgId === profile?.lastOrganizationId) ?? memberships[0] ?? null,
    authenticators,
    gate: resolveGate({
      roles: memberships.map((m) => m.role),
      currentLevel: levelRes.data.currentLevel,
      verifiedAuthenticators: authenticators.length,
    }),
  };
}

export const accessQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: accessKey(userId),
    queryFn: () => loadAccess(userId),
    staleTime: 60_000,
  });
