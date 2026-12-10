import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/integrations/supabase/types";

import { activeLinkCount, parseInputState } from "@/contracts/agent-contract";

import { isPreviewHost } from "./environment";
import { PREVIEW_BUCKET, previewPath } from "./inputs";
import { thresholdsFrom } from "./quality";
import {
  commandEffect,
  isCommandDue,
  seedInputs,
  seedOutputs,
  SIM_COMMAND_DELAY_MS,
  SIM_SAMPLE_RETENTION_MS,
  stepInput,
  wantsPreview,
  type SimInput,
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
  // The fake preview images go with the fake StreamHub.
  const inputs = await db.from("inputs").select("id").eq("streamhub_id", hubId);
  if (inputs.data && inputs.data.length > 0) {
    await db.storage
      .from(PREVIEW_BUCKET)
      .remove(inputs.data.map((input) => previewPath(orgId, input.id)));
  }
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
        effect = commandEffect(command.type, {
          ...input.data,
          active_links: activeLinkCount(parseInputState(input.data.state).links),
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

  const now = Date.now();
  const stepped = current.data.map((row) => ({
    id: row.id,
    next: stepInput(
      { ...(row as unknown as SimInput), state: parseInputState(row.state) },
      Math.random,
      thresholds,
      now,
    ),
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
          .filter((link) => link.rx_bitrate > 0)
          .map((link) => ({
            input_id: id,
            link_name: link.name,
            rx_kbps: link.rx_bitrate,
            rtt_ms: link.rtt,
            loss_pct: link.rx_percent_lost,
          })),
      ),
    ),
    _retention_seconds: SIM_SAMPLE_RETENTION_MS / 1000,
  });
  if (applied.error) throw new Error(applied.error.message);

  return { running: true as const, inputs: applied.data, commands };
}

/** Largest fake preview accepted, in bytes. */
const MAX_PREVIEW_BYTES = 200_000;

function decodeJpeg(base64: string): Uint8Array | null {
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    return null;
  }
  if (binary.length < 4 || binary.length > MAX_PREVIEW_BYTES) return null;
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  // A JPEG starts with FF D8.
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : null;
}

/**
 * Stores fake preview images. The database first confirms the StreamHub is simulated; files are
 * written only for its inputs that are connected, and only then `sim_touch_previews` (which
 * refuses real StreamHubs again) records the time the app uses to show them.
 */
export async function storeSimulatedPreviews(
  orgId: string,
  previews: { inputId: string; jpeg: string }[],
): Promise<number> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId || previews.length === 0) return 0;

  const asserted = await db.rpc("sim_assert_hub", { _hub: hubId });
  if (asserted.error) throw new Error(asserted.error.message);

  const inputs = await db
    .from("inputs")
    .select("id, connection_status")
    .eq("streamhub_id", hubId)
    .in(
      "id",
      previews.map((preview) => preview.inputId),
    );
  if (inputs.error) throw new Error(inputs.error.message);
  const allowed = new Set(inputs.data.filter(wantsPreview).map((input) => input.id));

  const stored: string[] = [];
  for (const preview of previews) {
    if (!allowed.has(preview.inputId)) continue;
    const bytes = decodeJpeg(preview.jpeg);
    if (!bytes) continue;
    const { error } = await db.storage
      .from(PREVIEW_BUCKET)
      .upload(previewPath(orgId, preview.inputId), bytes, {
        contentType: "image/jpeg",
        upsert: true,
        cacheControl: "0",
      });
    if (!error) stored.push(preview.inputId);
  }
  if (stored.length === 0) return 0;

  const touched = await db.rpc("sim_touch_previews", { _hub: hubId, _inputs: stored });
  if (touched.error) throw new Error(touched.error.message);
  return touched.data;
}
