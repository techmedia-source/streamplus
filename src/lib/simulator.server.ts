import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/integrations/supabase/types";

import { isPreviewHost } from "./environment";
import {
  CHANNEL,
  commandEffect,
  isCommandDue,
  seedInputs,
  seedOutputs,
  SIM_CAPABILITIES,
  SIM_COMMAND_DELAY_MS,
  SIM_SAMPLE_RETENTION_MS,
  stepInput,
  type SimInput,
} from "./simulator";

type Client = SupabaseClient<Database>;

/**
 * The simulator writes with the service role, so every call first proves two things: the request
 * comes from a development host, and the caller is owner or admin of the organization with the
 * authenticator code entered (the database decides, as the caller).
 */
export async function assertSimulatorAllowed(asCaller: Client, orgId: string, request: Request) {
  const hostname = new URL(request.url).hostname;
  if (!import.meta.env.DEV && !isPreviewHost(hostname)) throw new Error("forbidden");
  const { data, error } = await asCaller.rpc("can_manage_org", { _org: orgId });
  if (error || data !== true) throw new Error("forbidden");
}

async function admin(): Promise<Client> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function findHub(db: Client, orgId: string): Promise<string | null> {
  const { data, error } = await db
    .from("streamhubs")
    .select("id")
    .eq("org_id", orgId)
    .contains("capabilities", SIM_CAPABILITIES)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

export async function startSimulatedHub(orgId: string): Promise<string> {
  const db = await admin();
  const existing = await findHub(db, orgId);
  if (existing) return existing;

  const hub = await db
    .from("streamhubs")
    .insert({
      org_id: orgId,
      name: "StreamHub simulato",
      location: "Simulatore",
      api_version: "v1",
      firmware_version: "3.9.1-sim",
      capabilities: { ...SIM_CAPABILITIES, inputs: 8, sdi_outputs: 4 },
      status: "online",
    })
    .select("id")
    .single();
  if (hub.error) throw new Error(hub.error.message);
  const hubId = hub.data.id;

  try {
    const agent = await db.from("agents").insert({
      org_id: orgId,
      streamhub_id: hubId,
      token_hash: "simulated",
      version: "sim",
      last_seen_at: new Date().toISOString(),
      status: "online",
    });
    if (agent.error) throw new Error(agent.error.message);

    const inputs = await db
      .from("inputs")
      .insert(
        seedInputs().map((input) => ({
          ...input,
          state: input.state as unknown as NonNullable<Json>,
          org_id: orgId,
          streamhub_id: hubId,
        })),
      )
      .select("id, hub_index");
    if (inputs.error) throw new Error(inputs.error.message);
    const byIndex = new Map(inputs.data.map((row) => [row.hub_index, row.id]));

    const outputs = await db.from("outputs").insert(
      seedOutputs().map(({ inputIndex, ...output }) => {
        const inputId = inputIndex === null ? null : (byIndex.get(inputIndex + 1) ?? null);
        return {
          ...output,
          org_id: orgId,
          streamhub_id: hubId,
          input_id: inputId,
          status: inputId ? 1 : 0,
        };
      }),
    );
    if (outputs.error) throw new Error(outputs.error.message);
  } catch (error) {
    await db.from("streamhubs").delete().eq("id", hubId);
    throw error;
  }
  return hubId;
}

export async function removeSimulatedHub(orgId: string): Promise<boolean> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return false;
  const { error } = await db.from("streamhubs").delete().eq("id", hubId);
  if (error) throw new Error(error.message);
  return true;
}

async function completeDueCommands(db: Client, hubId: string, onlyId?: string): Promise<number> {
  let query = db
    .from("commands")
    .select("id, input_id, type, created_at")
    .eq("streamhub_id", hubId)
    .eq("status", "queued");
  if (onlyId) query = query.eq("id", onlyId);
  const queued = await query;
  if (queued.error) throw new Error(queued.error.message);

  let done = 0;
  for (const command of queued.data) {
    if (!isCommandDue(new Date(command.created_at).getTime(), Date.now())) continue;
    const now = new Date().toISOString();
    const update = await db
      .from("commands")
      .update({ status: "done", started_at: now, finished_at: now, result: { simulated: true } })
      .eq("id", command.id)
      .eq("status", "queued")
      .select("id");
    if (update.error) throw new Error(update.error.message);
    if (update.data.length === 0) continue;
    done += 1;

    if (!command.input_id) continue;
    const input = await db
      .from("inputs")
      .select("channel_status, connection_status, recorder_status")
      .eq("id", command.input_id)
      .maybeSingle();
    if (!input.data) continue;
    const effect = commandEffect(command.type, input.data);
    if (Object.keys(effect).length > 0) {
      await db
        .from("inputs")
        .update({ ...effect, updated_at: now })
        .eq("id", command.input_id);
    }
  }
  return done;
}

/** Completes one command of the fake StreamHub once it has waited the simulator's delay. */
export async function completeSimulatedCommand(orgId: string, commandId: string): Promise<number> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return 0;
  const first = await completeDueCommands(db, hubId, commandId);
  if (first > 0) return first;
  // Called a little early: wait out the rest of the delay once.
  await new Promise((resolve) => setTimeout(resolve, SIM_COMMAND_DELAY_MS / 2));
  return completeDueCommands(db, hubId, commandId);
}

/** One refresh of the fake StreamHub: states, quality, positions, link samples, pending commands. */
export async function tickSimulatedHub(orgId: string) {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { running: false as const, inputs: 0, commands: 0 };

  const commands = await completeDueCommands(db, hubId);

  const current = await db.from("inputs").select("*").eq("streamhub_id", hubId).order("hub_index");
  if (current.error) throw new Error(current.error.message);
  const now = new Date();
  const nowIso = now.toISOString();

  const stepped = current.data.map((row) => ({
    row,
    next: stepInput(row as unknown as SimInput),
  }));

  const upsert = await db.from("inputs").upsert(
    stepped.map(({ row, next }) => ({
      id: row.id,
      org_id: row.org_id,
      streamhub_id: row.streamhub_id,
      hub_index: row.hub_index,
      channel_status: next.channel_status,
      connection_status: next.connection_status,
      recorder_status: next.recorder_status,
      lat: next.lat,
      lon: next.lon,
      message: next.message,
      mission_id: next.mission_id,
      quality: next.quality,
      state: next.state as unknown as NonNullable<Json>,
      updated_at: nowIso,
    })),
  );
  if (upsert.error) throw new Error(upsert.error.message);

  const samples = stepped.flatMap(({ row, next }) =>
    next.state.links
      .filter((link) => link.rx_kbps > 0)
      .map((link) => ({
        input_id: row.id,
        ts: nowIso,
        link_name: link.name,
        rx_kbps: link.rx_kbps,
        rtt_ms: link.rtt_ms,
        loss_pct: link.loss_pct,
      })),
  );
  const ids = current.data.map((row) => row.id);
  const live = new Set(
    stepped.filter(({ next }) => next.channel_status === CHANNEL.running).map(({ row }) => row.id),
  );
  const outputs = await db.from("outputs").select("id, input_id").eq("streamhub_id", hubId);

  const results = await Promise.all([
    samples.length > 0 ? db.from("link_samples").insert(samples) : null,
    db
      .from("link_samples")
      .delete()
      .in("input_id", ids)
      .lt("ts", new Date(now.getTime() - SIM_SAMPLE_RETENTION_MS).toISOString()),
    db.from("agents").update({ last_seen_at: nowIso, status: "online" }).eq("streamhub_id", hubId),
    db.from("streamhubs").update({ status: "online" }).eq("id", hubId),
    ...(outputs.data ?? []).map((output) =>
      db
        .from("outputs")
        .update({
          status: output.input_id && live.has(output.input_id) ? 2 : output.input_id ? 1 : 0,
          updated_at: nowIso,
        })
        .eq("id", output.id),
    ),
  ]);
  const failed = results.find((result) => result?.error);
  if (failed?.error) throw new Error(failed.error.message);

  return { running: true as const, inputs: stepped.length, commands };
}
