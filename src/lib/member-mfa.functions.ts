import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** An owner removes every authenticator app of another member, who must then register one again. */
export const resetMemberAuthenticators = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ orgId: z.uuid(), userId: z.uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    // The database decides: caller is an owner of this organization, with the code entered,
    // and the target is another member of it.
    const allowed = await context.supabase.rpc("can_reset_member_mfa", {
      _org: data.orgId,
      _user: data.userId,
    });
    if (allowed.error || allowed.data !== true) {
      return { ok: false as const, removed: 0 };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const factors = await supabaseAdmin.auth.admin.mfa.listFactors({ userId: data.userId });
    if (factors.error) {
      console.error("[resetMemberAuthenticators] list failed", factors.error.message);
      return { ok: false as const, removed: 0 };
    }
    let removed = 0;
    for (const factor of factors.data.factors) {
      const result = await supabaseAdmin.auth.admin.mfa.deleteFactor({
        id: factor.id,
        userId: data.userId,
      });
      if (result.error) {
        console.error("[resetMemberAuthenticators] delete failed", result.error.message);
        return { ok: false as const, removed };
      }
      removed += 1;
    }
    // The administration log is written by the database, on behalf of the owner who asked.
    const logged = await supabaseAdmin.rpc("log_member_mfa_reset", {
      _org: data.orgId,
      _actor: context.userId,
      _user: data.userId,
    });
    if (logged.error) {
      console.error("[resetMemberAuthenticators] log failed", logged.error.message);
    }
    return { ok: true as const, removed };
  });
