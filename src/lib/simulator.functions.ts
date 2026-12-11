import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { parseInputState, type Command } from "@/contracts/agent-contract";

import { SIM_INPUT_COUNT } from "./simulator";
import {
  applySimulatedTick,
  assertSimulatorAllowed,
  finishSimulatedCommand,
  raiseSimulatedAlert,
  removeSimulatedHub,
  reportSimulatedHubFault,
  sendSimulatedFrames,
  startSimulatedHub,
  storeSimulatedPreviews,
  takeSimulatedCommands,
} from "./simulator.server";

const org = (data: unknown) => z.object({ orgId: z.uuid() }).parse(data);

/**
 * Creates the fake StreamHub of the organization (8 inputs; 4 SDI, 2 NDI and 2 IP outputs) when it
 * has none, and gives its fake Agent the token the server derives for it.
 */
export const startSimulator = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(org)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { hubId: await startSimulatedHub(data.orgId) };
  });

const hubFault = z.enum(["unreachable", "auth_error"]);
const status = z.number().int().min(0).max(4);
const update = z.object({
  id: z.uuid(),
  // The database finds the input by uid; the index is only data.
  uid: z.string().min(1).max(200),
  hub_index: z.number().int().min(0).max(1000),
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
        // Time for the heartbeat and the link samples.
        beat: z.boolean().default(false),
        updates: z.array(update).max(SIM_INPUT_COUNT * 2).default([]),
        samples: z.array(sample).max(SIM_INPUT_COUNT * 16).default([]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    if (data.fault) return reportSimulatedHubFault(data.orgId, data.fault);
    return applySimulatedTick(data.orgId, {
      beat: data.beat,
      updates: data.updates.map(({ state, lat, lon, ...rest }) => ({
        ...rest,
        ...(state === undefined ? {} : { state: parseInputState(state) }),
        ...(lat === undefined ? {} : { lat }),
        ...(lon === undefined ? {} : { lon }),
      })),
      samples: data.samples,
    });
  });

const command = z.object({
  id: z.uuid(),
  type: z.string().min(1).max(80),
  params: z.record(z.string(), z.unknown()),
  input: z.object({ id: z.uuid(), uid: z.string().min(1).max(200), hub_index: z.number().int() }).nullable(),
  output: z
    .object({
      kind: z.enum(["sdi", "ndi", "ip"]),
      hub_key: z.string().min(1).max(200),
      name: z.string().max(200).nullable(),
    })
    .optional(),
  expires_at: z.string().max(40),
});
const toCommand = ({ output, params, ...rest }: z.infer<typeof command>): Command => ({
  ...rest,
  // It arrived as JSON, so it is JSON.
  params: params as Command["params"],
  ...(output ? { output } : {}),
});

/** The fake Agent asks for its queued commands (`agent_fetch_commands`): they read "in esecuzione". */
export const startSimulatorCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(org)
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { commands: await takeSimulatedCommands(data.orgId) };
  });

/** Ends one command the fake Agent took: done with its effect, or failed while StreamHub fails. */
export const completeSimulatorCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z.object({ orgId: z.uuid(), command, fault: hubFault.optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return {
      outcome: await finishSimulatedCommand(data.orgId, toCommand(data.command), data.fault ?? null),
    };
  });

/** The fake Agent reports, late, a command it had left without a result. */
export const lateSimulatorCommand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ orgId: z.uuid(), command }).parse(data))
  .handler(async ({ data, context }) => {
    await assertSimulatorAllowed(context.supabase, data.orgId, getRequest());
    return { outcome: await finishSimulatedCommand(data.orgId, toCommand(data.command), null) };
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
