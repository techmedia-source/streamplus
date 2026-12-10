import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/integrations/supabase/types";

import {
  activeLinkCount,
  parseInputState,
  type PreviewFrame,
} from "@/contracts/agent-contract";

import { dispatchAlert } from "./alert-dispatch.server";
import type { AlertEvent } from "./alerts";
import { isPreviewHost } from "./environment";
import { PREVIEW_BUCKET, previewPath } from "./inputs";
import {
  commandEffect,
  isCommandDue,
  seedInputs,
  seedOutputs,
  SIM_COMMAND_DELAY_MS,
  SIM_HUB_ERRORS,
  SIM_SAMPLE_RETENTION_MS,
  wantsPreview,
  type SimHubFault,
  type SimSample,
  type SimUpdate,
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

/**
 * Settles one command of the fake StreamHub once it has waited the simulator's delay: done with
 * its effect on the input, or failed with an error while StreamHub is made not to answer.
 */
export async function settleSimulatedCommand(
  orgId: string,
  commandId: string,
  hubFault: SimHubFault | null,
): Promise<boolean> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return false;
  const found = await db
    .from("commands")
    .select("id, input_id, type, params, created_at")
    .eq("streamhub_id", hubId)
    .in("status", ["queued", "running"])
    .eq("id", commandId)
    .maybeSingle();
  if (found.error) throw new Error(found.error.message);
  const command = found.data;
  if (!command) return false;

  const wait = SIM_COMMAND_DELAY_MS - (Date.now() - new Date(command.created_at).getTime());
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (!isCommandDue(new Date(command.created_at).getTime(), Date.now())) return false;

  if (hubFault) {
    const failed = await db.rpc("sim_fail_command", {
      _hub: hubId,
      _command: command.id,
      _error: SIM_HUB_ERRORS[hubFault],
    });
    if (failed.error) throw new Error(failed.error.message);
    return failed.data;
  }

  let effect = {};
  if (command.input_id) {
    const input = await db
      .from("inputs")
      .select("channel_status, connection_status, recorder_status, state")
      .eq("id", command.input_id)
      .maybeSingle();
    if (input.data) {
      effect = commandEffect(
        command.type,
        { ...input.data, active_links: activeLinkCount(parseInputState(input.data.state).links) },
        command.params,
      );
    }
  }
  const completed = await db.rpc("sim_complete_command", {
    _hub: hubId,
    _command: command.id,
    _effect: json(effect),
  });
  if (completed.error) throw new Error(completed.error.message);
  return completed.data;
}

/** The fake Agent takes a command in charge: queued becomes running. */
export async function startSimulatedCommand(orgId: string, commandId: string): Promise<boolean> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return false;
  const started = await db.rpc("sim_start_command", { _hub: hubId, _command: commandId });
  if (started.error) throw new Error(started.error.message);
  return started.data;
}

/**
 * The fake Agent finally reports a command it had left without a result. Still running: it ends
 * normally. Already closed by the database: the result is stored as a late result.
 */
export async function deliverLateResult(
  orgId: string,
  commandId: string,
): Promise<"done" | "late" | "none"> {
  if (await settleSimulatedCommand(orgId, commandId, null)) return "done";
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return "none";
  const late = await db.rpc("sim_late_result", { _hub: hubId, _command: commandId });
  if (late.error) throw new Error(late.error.message);
  return late.data ? "late" : "none";
}

export interface SimAlertInput {
  event: AlertEvent;
  inputId: string | null;
  resolved: boolean;
  value?: number | undefined;
  durationS?: number | undefined;
}

/**
 * The fake Agent reports an event, exactly as the real one posts it to `dispatch-alerts`: the
 * database evaluates the rule and opens or closes the alert, then the notifications go out.
 * Only for the simulated StreamHub and its own inputs.
 */
export async function raiseSimulatedAlert(orgId: string, alert: SimAlertInput) {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { opened: false, resolved: 0, notified: 0 };
  const asserted = await db.rpc("sim_assert_hub", { _hub: hubId });
  if (asserted.error) throw new Error(asserted.error.message);
  if (alert.inputId) {
    const input = await db
      .from("inputs")
      .select("id")
      .eq("id", alert.inputId)
      .eq("streamhub_id", hubId)
      .maybeSingle();
    if (input.error || !input.data) throw new Error("forbidden");
  }
  const result = await dispatchAlert(db, {
    kind: "event",
    orgId,
    event: alert.event,
    inputId: alert.inputId,
    payload: {
      streamhub_id: hubId,
      ...(alert.inputId ? {} : { key: hubId }),
      ...(alert.resolved ? { resolved: true } : {}),
      ...(alert.value === undefined ? {} : { value: alert.value }),
      ...(alert.durationS === undefined ? {} : { duration_s: alert.durationS }),
    },
  });
  return { opened: result.opened, resolved: result.resolved, notified: result.notified };
}

export interface SimTickPayload {
  updates: SimUpdate[];
  samples: SimSample[];
}

/**
 * One refresh of the fake StreamHub, as computed by the open simulator page: the database only
 * stores it, through `sim_apply_tick`, which refuses a StreamHub that is not simulated and touches
 * only its inputs.
 */
export async function applySimulatedTick(orgId: string, payload: SimTickPayload) {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { running: false as const, inputs: 0 };

  const applied = await db.rpc("sim_apply_tick", {
    _hub: hubId,
    _inputs: json(
      payload.updates.map(({ state, ...update }) => ({
        ...update,
        // Whatever the page sent is stored only in the shape of the Agent contract.
        ...(state === undefined ? {} : { state: parseInputState(state) }),
      })),
    ),
    _samples: json(payload.samples),
    _retention_seconds: SIM_SAMPLE_RETENTION_MS / 1000,
  });
  if (applied.error) throw new Error(applied.error.message);
  return { running: true as const, inputs: applied.data };
}

/** A cycle in which the fake Agent is alive but the fake StreamHub does not answer it. */
export async function reportSimulatedHubFault(orgId: string, fault: SimHubFault) {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { running: false as const };
  const { error } = await db.rpc("sim_report_hub", {
    _hub: hubId,
    _status: fault,
    _error: SIM_HUB_ERRORS[fault],
  });
  if (error) throw new Error(error.message);
  return { running: true as const };
}

/**
 * Broadcasts fake live preview frames on `preview:{input_id}` and tells the page which inputs are
 * being watched now, so that it draws frames only for those. `sim_send_preview` refuses real
 * StreamHubs and inputs nobody is watching.
 */
export async function sendSimulatedFrames(
  orgId: string,
  frames: { inputId: string; frame: PreviewFrame }[],
): Promise<{ sent: number; watched: string[] }> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { sent: 0, watched: [] };

  let sent = 0;
  for (const { inputId, frame } of frames) {
    if (frame.jpeg_base64.length > MAX_PREVIEW_BYTES * 1.4) continue;
    const { data, error } = await db.rpc("sim_send_preview", {
      _hub: hubId,
      _input: inputId,
      _payload: json(frame),
    });
    if (error) throw new Error(error.message);
    if (data) sent += 1;
  }

  const inputs = await db.from("inputs").select("id").eq("streamhub_id", hubId);
  if (inputs.error) throw new Error(inputs.error.message);
  const ids = inputs.data.map((input) => input.id);
  if (ids.length === 0) return { sent, watched: [] };
  const sessions = await db
    .from("watch_sessions")
    .select("input_id")
    .in("input_id", ids)
    .gt("expires_at", new Date().toISOString());
  if (sessions.error) throw new Error(sessions.error.message);
  return { sent, watched: [...new Set(sessions.data.map((session) => session.input_id))] };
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
