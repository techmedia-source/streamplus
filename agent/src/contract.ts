/**
 * The Agent's own copy of "StreamPlus — Interfaccia dell'Agent v1" (11 December 2026).
 * Names, fields, error codes and limits are the contract: nothing here is imported from the web
 * app, and nothing in the web app imports this file.
 */

export const AGENT_TOKEN_HEADER = "x-agent-token";
export const PREVIEW_AUDIO_HEADER = "x-audio-levels";

export const RPC = {
  heartbeat: "agent_heartbeat",
  syncState: "agent_sync_state",
  reportLinks: "agent_report_links",
  fetchCommands: "agent_fetch_commands",
  completeCommand: "agent_complete_command",
  reportEvent: "agent_report_event",
} as const;

export const FUNCTIONS = {
  register: "register-agent",
  preview: "agent-preview",
} as const;

/** Event of the wake broadcast; its payload carries no data. */
export const WAKE_EVENT = "wake";

export const LIMITS = {
  heartbeatBytes: 16 * 1024,
  syncBytes: 256 * 1024,
  maxInputs: 64,
  maxOutputs: 64,
  maxSamples: 64,
  completeBytes: 32 * 1024,
  eventBytes: 8 * 1024,
  previewBytes: 150 * 1024,
  /** `rate_limited`: the Agent waits with a growing delay, up to this. */
  rateLimitMaxWaitMs: 10_000,
} as const;

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type HubStatus = "ok" | "unreachable" | "auth_error";

export interface HubInfo {
  version?: string;
  isoVersion?: string;
  abusAPIVersion?: string;
  capabilities?: Record<string, JsonValue>;
}

export interface HeartbeatRequest {
  agent_version: string;
  hub_status: HubStatus;
  hub_last_error: string | null;
  /** At start and every 10 minutes, otherwise null. */
  hub_info: HubInfo | null;
  /**
   * Proposed additions, not in the document yet: the server ignores them until it is updated.
   * `dry_run`: the Agent executes no command. `started_at`: when this process started.
   */
  dry_run: boolean;
  started_at: string;
}

export interface QualityThresholds {
  residual_loss_warn_pct: number;
  residual_loss_bad_pct: number;
}

export interface AgentConfig {
  poll_ms: number;
  command_poll_ms: number;
  wake_topic: string;
  quality: Record<string, unknown>;
  read_only: boolean;
}

export interface HeartbeatResponse {
  server_time: string;
  watched_inputs: string[];
  config: AgentConfig;
}

export type QualityClass = "good" | "warn" | "bad";
export type QualityReason = "no_links" | "residual_loss" | "links_lost";

/** `liveInfo` of GET /inputs/{id}/live/info, field names untouched. */
export type LiveInfo = Record<string, string | number>;

/** One entry of `links_stats` of GET /inputs/{id}/linkStats, field names untouched. */
export interface LinkStatistic {
  name: string;
  itf_name?: string;
  rx_bitrate: number;
  tx_bitrate: number;
  rtt: number;
  owdR: number;
  rx_percent_lost: number;
  rx_lost_nb_packets: number;
  tx_percent_lost: number;
  tx_lost_nb_packets: number;
  recv_packets: number;
  recv_bytes: number;
  send_packets: number;
  send_bytes: number;
}

export interface StreamStatsEntry {
  name: string;
  [counter: string]: string | number;
}
export const STREAM_STATS_GROUPS = ["ip", "video", "audio", "mpegts-down", "mpegts-up"] as const;
export type StreamStats = Partial<Record<(typeof STREAM_STATS_GROUPS)[number], StreamStatsEntry[]>>;

/** The content of `inputs.state`. */
export interface InputStateJson {
  liveInfo: LiveInfo | null;
  links: LinkStatistic[];
  streamStats: StreamStats | null;
  agent: {
    links_at_start: number | null;
    residual_loss_pct: number | null;
    quality: QualityClass | null;
    links_active: number | null;
    quality_reason: QualityReason | null;
  };
}

export interface InputState {
  uid: string;
  hub_index: number;
  hardware_id: string | null;
  display_name: string | null;
  channel_status: number;
  connection_status: number;
  recorder_status: number;
  product: string | null;
  firmware: string | null;
  lat: number | null;
  lon: number | null;
  message: string | null;
  mission_id: string | null;
  quality: QualityClass | null;
  state?: InputStateJson;
}

export type OutputKind = "sdi" | "ndi" | "ip";

export interface OutputState {
  kind: OutputKind;
  hub_key: string;
  name: string | null;
  status: number;
  input_uid: string | null;
  lockstate: boolean;
  mode: string | null;
  message: string | null;
}

export interface SyncStateRequest {
  poll_ok: boolean;
  full: boolean;
  inputs: InputState[];
  outputs: OutputState[];
}
export interface SyncStateResponse {
  inputs: { uid: string; id: string }[];
  outputs: { kind: OutputKind; hub_key: string; id: string }[];
}

export interface LinkSample {
  input_id: string;
  ts: string;
  link_name: string;
  rx_kbps: number;
  rtt_ms: number;
  loss_pct: number;
}

export interface Command {
  id: string;
  type: string;
  params: Record<string, JsonValue>;
  input: { id: string; uid: string; hub_index: number } | null;
  output?: { kind: OutputKind; hub_key: string; name: string | null } | null;
  expires_at: string;
}

/** `result` of `agent_complete_command`. */
export interface Esito {
  hub_status_code: number;
  hub_response: JsonValue;
  verified: boolean;
  duration_ms: number;
}

export interface CompleteCommandRequest {
  command_id: string;
  status: "done" | "failed";
  result: Esito | null;
  error: string | null;
}

/** Events of the document. */
export const EVENTS = {
  liveDropped: "live.dropped",
  unitDisconnected: "unit.disconnected",
  lossHigh: "loss.high",
  outputError: "output.error",
  /** Diagnostics: recorded by the server, they open no alert. */
  unexpectedResponse: "hub.unexpected_response",
  eventsDropped: "agent.events_dropped",
} as const;

/** Errors the Agent writes in `error` of a failed command. The first three are in the document. */
export const COMMAND_ERROR = {
  hubUnreachable: "hub_unreachable",
  hubAuthError: "hub_auth_error",
  inputNotFound: "input_not_found",
  /** Additions approved by the owner (11/12/2026); each has its message in the app. */
  dryRun: "dry_run",
  hubTimeout: "hub_timeout",
  unsupportedType: "unsupported_type",
  commandExpired: "command_expired",
  hubError: "hub_error",
  invalidParams: "invalid_params",
  outputNotFound: "output_not_found",
  /** StreamHub accepted the call, but the state did not confirm it in time: never a success. */
  unverified: "unverified",
} as const;

/** Types the document admits; `route.ndi` stays out until verified on the unit. */
export function isAdmittedCommandType(type: string): boolean {
  return (
    /^(live|record|mojo|forward)\.[a-z0-9_.]+$/.test(type) ||
    type === "route.sdi" ||
    type === "route.ip" ||
    type === "files.list"
  );
}
