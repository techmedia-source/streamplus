import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import { ORG_ROLES, type OrgRole } from "./roles";

/**
 * Highest role of the caller across their organizations, read as the caller (RLS applies).
 * Undefined when nobody is signed in or the token is not valid.
 */
export async function callerRole(authorization: string | null): Promise<OrgRole | undefined> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!url || !key || token.split(".").length !== 3) return undefined;

  const client = createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
  const claims = await client.auth.getClaims(token);
  const userId = claims.data?.claims.sub;
  if (claims.error || !userId) return undefined;

  // Owner and admin rows are visible to themselves; their role counts only with the code entered.
  if (claims.data?.claims["aal"] !== "aal2") return undefined;
  const { data } = await client.from("memberships").select("role").eq("user_id", userId);
  const roles = new Set((data ?? []).map((row) => row.role));
  return ORG_ROLES.find((role) => roles.has(role));
}
