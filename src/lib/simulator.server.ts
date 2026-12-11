import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import {
  activeLinkCount,
  AGENT_RPC,
  COMMAND_ERROR,
  parseInputState,
  PREVIEW_MAX_BYTES,
  type Command,
  type CompleteCommandRequest,
  type CompleteCommandResponse,
  type Esito,
  type FetchCommandsResponse,
  type HeartbeatRequest,
  type HeartbeatResponse,
  type InputState,
  type OutputState,
  type PreviewFrame,
  type ReportLinksRequest,
  type ReportLinksResponse,
  type SyncStateRequest,
  type SyncStateResponse,
} from "@/contracts/agent-contract";

import { agentCall, previewCall, sha256Hex, simAgentToken, unwrap } from "./agent-api.server";
import type { AlertEvent } from "./alerts";
import { isPreviewHost } from "./environment";
import { PREVIEW_BUCKET, previewPath } from "./inputs";
import {
  applyEffectToState,
  commandEffect,
  seedInputs,
  seedOutputStates,
  SIM_COMMAND_ERRORS,
  SIM_HUB_ERRORS,
  simOutputStatus,
  toInputState,
  wantsPreview,
  type SimHubFault,
  type SimSample,
  type SimUpdate,
} from "./simulator";

type Client = SupabaseClient<Database>;

/**
 * Who may run the simulator: the database decides, as the caller, that they are owner or admin of
 * the organization with the authenticator code entered. The host check is only a second gate (a
 * request can lie about its host).
 *
 * The simulator is a fake Agent: everything it writes goes through the Agent interface
 * (`agent_*` functions and the preview pair) with a token of its own, which can only reach the
 * simulated StreamHub that token belongs to. The service role is used only to read, to create or
 * remove that fake StreamHub (`sim_create_hub`, `sim_remove_hub`) and to stand in for the
 * `agent-preview` Edge Function.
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
    .eq("is_simulated", true)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

const heartbeat = (token: string, body: HeartbeatRequest) =>
  agentCall<HeartbeatResponse>(token, AGENT_RPC.heartbeat, body);
const sync = (token: string, body: SyncStateRequest) =>
  agentCall<SyncStateResponse>(token, AGENT_RPC.syncState, body);
const complete = (token: string, body: CompleteCommandRequest) =>
  agentCall<CompleteCommandResponse>(token, AGENT_RPC.completeCommand, body);

const BEAT_OK: HeartbeatRequest = {
  agent_version: "sim",
  hub_status: "ok",
  hub_last_error: null,
  hub_info: null,
};

/**
 * Creates the fake StreamHub with its fake Agent (the database stores only the hash of the
 * token), then fills it the way a real Agent does: a heartbeat and a full snapshot.
 */
export async function startSimulatedHub(orgId: string): Promise<string> {
  const db = await admin();
  const token = await simAgentToken(orgId);
  const { data: hubId, error } = await db.rpc("sim_create_hub", {
    _org: orgId,
    _token_hash: await sha256Hex(token),
  });
  if (error) throw new Error(error.message);

  const existing = await db
    .from("inputs")
    .select("id", { count: "exact", head: true })
    .eq("streamhub_id", hubId);
  if (existing.error) throw new Error(existing.error.message);
  unwrap(await heartbeat(token, BEAT_OK));
  if ((existing.count ?? 0) === 0) {
    const inputs = seedInputs();
    unwrap(
      await sync(token, {
        poll_ok: true,
        full: true,
        inputs: inputs.map(toInputState),
        outputs: seedOutputStates(inputs),
      }),
    );
  }
  return hubId;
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

/** The fake Agent asks for its queued commands: the database hands them over as `running`. */
export async function takeSimulatedCommands(orgId: string): Promise<Command[]> {
  const token = await simAgentToken(orgId);
  const taken = unwrap(
    await agentCall<FetchCommandsResponse>(token, AGENT_RPC.fetchCommands, { max: 10 }),
  );
  return taken.commands;
}

export type SimCommandOutcome = "done" | "failed" | "late" | "none";

const esito = (startedAt: number, code: number, verified: boolean): Esito => ({
  hub_status_code: code,
  hub_response: { simulated: true },
  verified,
  duration_ms: Date.now() - startedAt,
});

/**
 * The fake Agent ends a command it took: failed while StreamHub is made not to answer; otherwise
 * it applies the command's effect to the fake StreamHub, reports the new state with a sync, and
 * then the outcome. A command the database already closed for lack of a result keeps that
 * outcome: only the late result is stored, with no effect.
 */
export async function finishSimulatedCommand(
  orgId: string,
  command: Command,
  hubFault: SimHubFault | null,
): Promise<SimCommandOutcome> {
  const startedAt = Date.now();
  const token = await simAgentToken(orgId);
  const report = async (body: Omit<CompleteCommandRequest, "command_id">, ok: SimCommandOutcome) => {
    const result = await complete(token, { command_id: command.id, ...body });
    if (!result.ok) {
      if (result.error === "invalid_state") return "none";
      throw new Error(result.error);
    }
    return result.late ? "late" : ok;
  };
  const fail = (error: string, code: number) =>
    report({ status: "failed", result: esito(startedAt, code, false), error }, "failed");

  if (hubFault) return fail(SIM_COMMAND_ERRORS[hubFault], hubFault === "auth_error" ? 401 : 0);

  const db = await admin();
  const current = await db.from("commands").select("status").eq("id", command.id).maybeSingle();
  if (current.error) throw new Error(current.error.message);

  if (current.data?.status === "running" && command.input) {
    const input = await db
      .from("inputs")
      .select("uid, hub_index, channel_status, connection_status, recorder_status, state")
      .eq("id", command.input.id)
      .maybeSingle();
    if (input.error) throw new Error(input.error.message);
    // The input is always found by uid: if it is gone the command fails, never runs elsewhere.
    if (!input.data || input.data.uid !== command.input.uid) {
      return fail(COMMAND_ERROR.inputNotFound, 404);
    }
    const state = parseInputState(input.data.state);
    const effect = commandEffect(
      command.type,
      { ...input.data, active_links: activeLinkCount(state.links) },
      command.params,
    );
    const inputs: InputState[] =
      Object.keys(effect).length === 0
        ? []
        : [
            {
              uid: input.data.uid,
              hub_index: input.data.hub_index,
              ...(effect.channel_status === undefined ? {} : { channel_status: effect.channel_status }),
              ...(effect.recorder_status === undefined
                ? {}
                : { recorder_status: effect.recorder_status }),
              state: applyEffectToState(state, effect),
            },
          ];
    // Routing: the output now carries the input of the command.
    const outputs: OutputState[] =
      command.output && command.type.startsWith("route.")
        ? [
            {
              kind: command.output.kind,
              hub_key: command.output.hub_key,
              input_uid: command.input.uid,
              status: 2,
              message: null,
            },
          ]
        : [];
    if (inputs.length > 0 || outputs.length > 0) {
      unwrap(await sync(token, { poll_ok: true, full: false, inputs, outputs }));
    }
  }
  return report({ status: "done", result: esito(startedAt, 200, true), error: null }, "done");
}

export interface SimAlertInput {
  event: AlertEvent;
  inputId: string | null;
  resolved: boolean;
  value?: number | undefined;
  durationS?: number | undefined;
}

/**
 * The fake Agent reports an event with `agent_report_event`, as the real one does: a row of
 * `agent_events`, where the database evaluates the rule and opens or closes the alert.
 * "Agent non raggiungibile" is not an Agent event: the database raises it for real Agents and
 * skips simulated StreamHubs, so the simulator stands in for it through `sim_report_event`, which
 * accepts nothing else.
 */
export async function raiseSimulatedAlert(orgId: string, alert: SimAlertInput) {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { opened: false, resolved: 0 };
  const payload = {
    ...(alert.resolved ? { resolved: true } : {}),
    ...(alert.value === undefined ? {} : { value: alert.value }),
    ...(alert.durationS === undefined ? {} : { duration_s: alert.durationS }),
  };

  if (alert.event === "agent.offline") {
    const reported = await db.rpc("sim_report_event", {
      _hub: hubId,
      _event: alert.event,
      // The generated types call every argument required; the database wants none here.
      _input: null as unknown as string,
      _payload: { key: hubId, ...payload },
    });
    if (reported.error) throw new Error(reported.error.message);
    const result = (reported.data ?? {}) as { alert_id?: string | null; resolved?: number };
    return { opened: Boolean(result.alert_id), resolved: result.resolved ?? 0 };
  }

  const reported = unwrap(
    await agentCall<{ alert_id: string | null; resolved: number }>(
      await simAgentToken(orgId),
      AGENT_RPC.reportEvent,
      { _event: alert.event, _input: alert.inputId, _payload: payload },
    ),
  );
  return { opened: Boolean(reported.alert_id), resolved: reported.resolved };
}

export interface SimTickPayload {
  /** Time for the heartbeat and the link samples (every `SIM_BEAT_MS`). */
  beat: boolean;
  updates: SimUpdate[];
  samples: SimSample[];
}

/**
 * One refresh of the fake StreamHub, as computed by the open simulator page and sent the way the
 * Agent sends it: `agent_sync_state` with the inputs (found by `uid`) and the outputs whose state
 * changed, and on a beat `agent_heartbeat` and `agent_report_links`.
 */
export async function applySimulatedTick(orgId: string, payload: SimTickPayload) {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { running: false as const, inputs: 0 };
  const token = await simAgentToken(orgId);

  if (payload.beat) unwrap(await heartbeat(token, BEAT_OK));

  // An output follows the input it carries: playing while that input is live.
  const channel = new Map(payload.updates.map((update) => [update.id, update.channel_status]));
  const current = await db
    .from("outputs")
    .select("kind, hub_key, status, input_id")
    .eq("streamhub_id", hubId);
  if (current.error) throw new Error(current.error.message);
  const outputs = current.data.flatMap((output): OutputState[] => {
    const carried = output.input_id === null ? null : channel.get(output.input_id);
    if (carried === undefined) return [];
    const status = simOutputStatus(carried);
    return status === output.status ? [] : [{ kind: output.kind, hub_key: output.hub_key, status }];
  });

  unwrap(
    await sync(token, {
      poll_ok: true,
      full: false,
      inputs: payload.updates.map(({ id: _id, state, ...update }) => ({
        ...update,
        // Whatever the page sent is stored only in the shape of the Agent contract.
        ...(state === undefined ? {} : { state: parseInputState(state) }),
      })),
      outputs,
    }),
  );

  if (payload.beat && payload.samples.length > 0) {
    const ts = new Date().toISOString();
    const body: ReportLinksRequest = { samples: payload.samples.map((sample) => ({ ...sample, ts })) };
    unwrap(await agentCall<ReportLinksResponse>(token, AGENT_RPC.reportLinks, body));
  }
  return { running: true as const, inputs: payload.updates.length };
}

/** A beat in which the fake Agent is alive but the fake StreamHub does not answer it. */
export async function reportSimulatedHubFault(orgId: string, fault: SimHubFault) {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { running: false as const };
  const token = await simAgentToken(orgId);
  unwrap(
    await heartbeat(token, {
      agent_version: "sim",
      hub_status: fault,
      hub_last_error: SIM_HUB_ERRORS[fault],
      hub_info: null,
    }),
  );
  // The poll failed: last_poll_at does not advance.
  unwrap(await sync(token, { poll_ok: false, full: false, inputs: [], outputs: [] }));
  return { running: true as const };
}

type PreviewGrant = { watched: boolean; org_id: string; path?: string };

/**
 * Broadcasts fake live preview frames on `preview:{input_id}` the way the `agent-preview` Edge
 * Function does (`agent_authorize_preview`, then `agent_commit_preview`), and tells the page which
 * inputs are being watched now, so that it draws frames only for those.
 */
export async function sendSimulatedFrames(
  orgId: string,
  frames: { inputId: string; frame: PreviewFrame }[],
): Promise<{ sent: number; watched: string[] }> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId) return { sent: 0, watched: [] };
  const token = await simAgentToken(orgId);

  let sent = 0;
  for (const { inputId, frame } of frames) {
    if (frame.jpeg_base64.length > PREVIEW_MAX_BYTES * 1.4) continue;
    const grant = await previewCall<PreviewGrant>(token, "agent_authorize_preview", {
      _input_id: inputId,
      _mode: "live",
    });
    if (!grant.ok || !grant.watched) continue;
    const committed = await previewCall<{ sent: boolean }>(token, "agent_commit_preview", {
      _input_id: inputId,
      _mode: "live",
      _frame: frame,
    });
    if (committed.ok && committed.sent) sent += 1;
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

function decodeJpeg(base64: string): Uint8Array | null {
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    return null;
  }
  if (binary.length < 4 || binary.length > PREVIEW_MAX_BYTES) return null;
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  // A JPEG starts with FF D8.
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : null;
}

/**
 * Stores fake preview images the way the `agent-preview` Edge Function does: the database
 * authorizes the fake Agent for that input and gives the path, the file is written, and
 * `agent_commit_preview` records the time the app uses to show it.
 */
export async function storeSimulatedPreviews(
  orgId: string,
  previews: { inputId: string; jpeg: string }[],
): Promise<number> {
  const db = await admin();
  const hubId = await findHub(db, orgId);
  if (!hubId || previews.length === 0) return 0;
  const token = await simAgentToken(orgId);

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

  let stored = 0;
  for (const preview of previews) {
    if (!allowed.has(preview.inputId)) continue;
    const bytes = decodeJpeg(preview.jpeg);
    if (!bytes) continue;
    const grant = await previewCall<PreviewGrant>(token, "agent_authorize_preview", {
      _input_id: preview.inputId,
      _mode: "thumb",
    });
    if (!grant.ok || !grant.path) continue;
    const { error } = await db.storage.from(PREVIEW_BUCKET).upload(grant.path, bytes, {
      contentType: "image/jpeg",
      upsert: true,
      cacheControl: "0",
    });
    if (error) continue;
    const committed = await previewCall<{ sent: boolean }>(token, "agent_commit_preview", {
      _input_id: preview.inputId,
      _mode: "thumb",
    });
    if (committed.ok) stored += 1;
  }
  return stored;
}
