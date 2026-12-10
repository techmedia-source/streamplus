import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/integrations/supabase/types";

import { isPreviewHost } from "./environment";
import { thresholdsFrom } from "./quality";
import {
  commandEffect,
  isCommandDue,
  seedInputs,
  seedOutputs,
  SIM_COMMAND_DELAY_MS,
  SIM_SAMPLE_RETENTION_MS,
  stepInput,
  type SimInput,
  type SimState,
} from "./simulator";

type Client = SupabaseClient<Database>;

/**
 * Who may run the simulator: the database decides, as the caller, that they are owner or admin of
 * the organization with the authenticator code entered. The host check is only a second gate (a
 * request can lie about its host). What protects real state is the database: every write below
 * goes through a `sim_*` function that refuses any StreamHub whose `is_simulated` is not true.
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

const json = (value: unknown) => value as Json;

async function findHub(db: Client, orgId: string): Promise<string | null> {
  const { data, error } = await db
    .from("streamhubs")
    .select("id")
    .eq("org_id", orgId)
    .eq("is_simulated", true)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

export async function startSimulatedHub(orgId: string): Promise<string> {
  const db = await admin();
  const { data, error } = await db.rpc("sim_create_hub", {
    _org: orgId,
    _inputs: json(seedInputs()),
    _outputs: json(
      seedOutputs().map(({ inputIndex, ...output }) => ({
        ...output,
        input_hub_index: inputIndex === null ? null : inputIndex + 1,
      })),
    ),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function removeSimulatedHub(orgId: string): Promise<boolean> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return false;
  const { error } = await db.rpc("sim_remove_hub", { _hub: hubId });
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

    let effect = {};
    if (command.input_id) {
      const input = await db
        .from("inputs")
        .select("channel_status, connection_status, recorder_status, state")
        .eq("id", command.input_id)
        .maybeSingle();
      if (input.data) {
        const links = (input.data.state as Partial<SimState> | null)?.links ?? [];
        effect = commandEffect(command.type, {
          ...input.data,
          active_links: links.filter((link) => link.rx_kbps > 0).length,
        });
      }
    }
    const completed = await db.rpc("sim_complete_command", {
      _hub: hubId,
      _command: command.id,
      _effect: json(effect),
    });
    if (completed.error) throw new Error(completed.error.message);
    if (completed.data) done += 1;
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

  const [current, settings] = await Promise.all([
    db.from("inputs").select("*").eq("streamhub_id", hubId).order("hub_index"),
    db.from("org_quality_settings").select("*").eq("org_id", orgId).maybeSingle(),
  ]);
  if (current.error) throw new Error(current.error.message);
  if (settings.error) throw new Error(settings.error.message);
  const thresholds = thresholdsFrom(settings.data);

  const stepped = current.data.map((row) => ({
    id: row.id,
    next: stepInput(row as unknown as SimInput, Math.random, thresholds),
  }));

  const applied = await db.rpc("sim_apply_tick", {
    _hub: hubId,
    _inputs: json(
      stepped.map(({ id, next }) => ({
        id,
        channel_status: next.channel_status,
        connection_status: next.connection_status,
        recorder_status: next.recorder_status,
        lat: next.lat,
        lon: next.lon,
        message: next.message,
        mission_id: next.mission_id,
        quality: next.quality,
        state: next.state,
      })),
    ),
    _samples: json(
      stepped.flatMap(({ id, next }) =>
        next.state.links
          .filter((link) => link.rx_kbps > 0)
          .map((link) => ({
            input_id: id,
            link_name: link.name,
            rx_kbps: link.rx_kbps,
            rtt_ms: link.rtt_ms,
            loss_pct: link.loss_pct,
          })),
      ),
    ),
    _retention_seconds: SIM_SAMPLE_RETENTION_MS / 1000,
  });
  if (applied.error) throw new Error(applied.error.message);

  return { running: true as const, inputs: applied.data, commands };
}
