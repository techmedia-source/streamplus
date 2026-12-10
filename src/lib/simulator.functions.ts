import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { parseInputState } from "@/contracts/agent-contract";

import { SIM_INPUT_COUNT } from "./simulator";
import {
  applySimulatedTick,
  deliverLateResult,
  raiseSimulatedAlert,
  startSimulatedCommand,
  assertSimulatorAllowed,
  removeSimulatedHub,
  reportSimulatedHubFault,
  sendSimulatedFrames,
  settleSimulatedCommand,
  startSimulatedHub,
  storeSimulatedPreviews,
} from "./simulator.server";

const org = (data: unknown) => z.object({ orgId: z.uuid() }).parse(data);

/** Creates the fake StreamHub of the organization (8 inputs; 4 SDI, 2 NDI and 2 IP outputs) when it has none. */
export const startSimulator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(org)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { hubId: await startSimulatedHub(data.orgId) };
  });

const hubFault = z.enum(["unreachable", "auth_error"]);
const status = z.number().int().min(0).max(9);
const update = z.object({
  id: z.uuid(),
  channel_status: status,
  connection_status: status,
  recorder_status: status,
  message: z.string().max(200).nullable(),
  mission_id: z.string().max(80).nullable(),
  quality: z.enum(["good", "warn", "bad"]).nullable(),
  // Normalised to the Agent contract on the server before it is stored.
  state: z.record(z.string(), z.unknown()).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
});
const sample = z.object({
  input_id: z.uuid(),
  link_name: z.string().min(1).max(40),
  rx_kbps: z.number().int().min(0).max(1_000_000),
  rtt_ms: z.number().int().min(0).max(60_000),
  loss_pct: z.number().min(0).max(100),
});

/**
 * One refresh of the fake StreamHub; the open simulator page computes it every 2 seconds and this
 * stores it. With `fault`, the Agent only reports that StreamHub does not answer.
 */
export const tickSimulator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        orgId: z.uuid(),
        fault: hubFault.optional(),
        updates: z.array(update).max(SIM_INPUT_COUNT * 2).default([]),
        samples: z.array(sample).max(SIM_INPUT_COUNT * 16).default([]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    if (data.fault) return reportSimulatedHubFault(data.orgId, data.fault);
    return applySimulatedTick(data.orgId, {
      updates: data.updates.map(({ state, lat, lon, ...rest }) => ({
        ...rest,
        ...(state === undefined ? {} : { state: parseInputState(state) }),
        ...(lat === undefined ? {} : { lat }),
        ...(lon === undefined ? {} : { lon }),
      })),
      samples: data.samples,
    });
  });

/** Settles one queued command of the fake StreamHub, 800 ms after it was sent: done, or failed. */
export const completeSimulatorCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z.object({ orgId: z.uuid(), commandId: z.uuid(), fault: hubFault.optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return {
      settled: await settleSimulatedCommand(data.orgId, data.commandId, data.fault ?? null),
    };
  });

const commandRef = (data: unknown) =>
  z.object({ orgId: z.uuid(), commandId: z.uuid() }).parse(data);

/** The fake Agent takes a command in charge: it reads "in esecuzione" until it ends. */
export const startSimulatorCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(commandRef)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { started: await startSimulatedCommand(data.orgId, data.commandId) };
  });

/** The fake Agent reports, late, a command it had left without a result. */
export const lateSimulatorCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(commandRef)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { outcome: await deliverLateResult(data.orgId, data.commandId) };
  });

/** The fake Agent reports an alert event of the simulated StreamHub, or its end. */
export const raiseSimulatorAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        orgId: z.uuid(),
        event: z.enum(["live.dropped", "unit.disconnected", "loss.high", "agent.offline"]),
        inputId: z.uuid().nullable(),
        resolved: z.boolean(),
        value: z.number().min(0).max(100).optional(),
        durationS: z.number().min(0).max(86_400).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return raiseSimulatedAlert(data.orgId, data);
  });

const audioLevel = z.object({ peak: z.number().min(-50).max(0), decay: z.number().min(-50).max(0) });

/** Broadcasts the fake live preview frames the page draws every second for watched inputs. */
export const sendSimulatorFrames = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        orgId: z.uuid(),
        frames: z
          .array(
            z.object({
              inputId: z.uuid(),
              frame: z.object({
                jpeg_base64: z.string().min(1).max(280_000),
                audio_levels: z.array(audioLevel).max(8),
              }),
            }),
          )
          .max(SIM_INPUT_COUNT),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return sendSimulatedFrames(data.orgId, data.frames);
  });

/** Deletes the fake StreamHub with its inputs, outputs, samples and commands. */
export const removeSimulator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(org)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { removed: await removeSimulatedHub(data.orgId) };
  });

/** Stores the fake preview images the simulator page draws every 5 seconds. */
export const storeSimulatorPreviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        orgId: z.uuid(),
        previews: z.array(z.object({ inputId: z.uuid(), jpeg: z.string().max(280_000) })).max(16),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { stored: await storeSimulatedPreviews(data.orgId, data.previews) };
  });
