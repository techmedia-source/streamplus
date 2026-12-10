import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  assertSimulatorAllowed,
  completeSimulatedCommand,
  removeSimulatedHub,
  startSimulatedHub,
  tickSimulatedHub,
} from "./simulator.server";

const org = (data: unknown) => z.object({ orgId: z.uuid() }).parse(data);

/** Creates the fake StreamHub of the organization (8 inputs, 4 SDI outputs) when it has none. */
export const startSimulator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(org)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { hubId: await startSimulatedHub(data.orgId) };
  });

/** One refresh of the fake StreamHub; the open simulator page calls it every 2 seconds. */
export const tickSimulator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(org)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return tickSimulatedHub(data.orgId);
  });

/** Marks one queued command of the fake StreamHub as done, 800 ms after it was sent. */
export const completeSimulatorCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ orgId: z.uuid(), commandId: z.uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { done: await completeSimulatedCommand(data.orgId, data.commandId) };
  });

/** Deletes the fake StreamHub with its inputs, outputs, samples and commands. */
export const removeSimulator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(org)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { removed: await removeSimulatedHub(data.orgId) };
  });
