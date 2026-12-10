import { supabase } from "@/integrations/supabase/client";

import { ORG_ROLES, type OrgRole } from "./roles";

export type InvitationPreview =
  | { status: "not_found" | "revoked" | "used" | "expired" }
  | { status: "valid"; organizationName: string; email: string; role: OrgRole };

/** What the holder of an invitation link may see before signing in. */
export async function readInvitation(token: string): Promise<InvitationPreview> {
  const { data, error } = await supabase.rpc("get_invitation", { _token: token });
  if (error) throw error;
  const row = (data ?? {}) as Record<string, unknown>;
  const status = row["status"];
  const role = ORG_ROLES.find((candidate) => candidate === row["role"]);
  if (status === "valid" && role && typeof row["email"] === "string") {
    return {
      status,
      organizationName:
        typeof row["organization_name"] === "string" ? row["organization_name"] : "",
      email: row["email"],
      role,
    };
  }
  return {
    status:
      status === "revoked" || status === "used" || status === "expired" ? status : "not_found",
  };
}
