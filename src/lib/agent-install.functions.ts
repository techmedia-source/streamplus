import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { resolveAgentImage } from "./agent-install";

/** Image of the Agent for the install command: the `AGENT_IMAGE` setting, never a name in code. */
export const getAgentInstallConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => resolveAgentImage(process.env["AGENT_IMAGE"]));
